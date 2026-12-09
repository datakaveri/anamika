import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

from models.types import (
    DatasetProfile,
    KeyIdentifierScanResponse,
    SuggestConfigResponse,
)
from services.key_identifier_scanner import scan_key_identifiers
from services.local_classifier import classify_unknown_columns as sklearn_classify
from services.rule_suggester import RuleResult, apply_rules
from services.technique_suggester import suggest_for_confirmed

_NOTE_DEFAULT    = "Suggested identifiers based on re-identification risk and utility."
_NOTE_CLASSIFIED = "Local classifier identified {n} column(s) not matched by rules."
_NOTE_REVIEW     = "{n} column(s) could not be auto-classified. Manual review recommended."
_NOTE_OLA        = "Quasi-identifier columns are blocked from transformation until OLA generalization runs."


def _merge_classified(
    rules: RuleResult, classified: Dict[str, str], profile: DatasetProfile
) -> int:
    from services.masking_variants import determine_masking_config

    count = 0
    for col_name, action in classified.items():
        count += 1
        stats = profile.columns.get(col_name)
        dtype = stats.dtype if stats else "unknown"

        if action == "suppress":
            rules.suppress.append(col_name)
        elif action == "encrypt_standard":
            rules.encrypt.append({col_name: {"format_preserving": False}})
        elif action == "encrypt_fpe":
            rules.encrypt.append({col_name: {"format_preserving": True}})
        elif action == "hash":
            rules.hashing_with_salt.append(col_name)
        elif action == "mask":
            samples = [
                str(row.get(col_name, ""))
                for row in profile.sample_rows
                if str(row.get(col_name, "")).strip()
            ][:5]
            cfg = determine_masking_config(col_name, dtype, samples)
            rules.masking.append({"column": col_name, **cfg})
        elif action == "tokenize":
            rules.tokenization.append({"column": col_name, "prefix": "TK-", "digits": 8})
        elif action == "charcloak":
            rules.charcloak.append(col_name)
        elif action == "sensitive":
            rules.sensitive.append(col_name)
        elif action == "free_text_anonymization":
            rules.free_text_anonymization.append(col_name)
        elif action == "ignore":
            rules.not_anonymized.append(col_name)
        elif action == "quasi_categorical":
            # Categorical QI disabled for now — hierarchy support exists but not active
            rules.not_anonymized.append(col_name)
        elif action == "quasi_numerical":
            rules.numerical_qi.append({"column": col_name, "type": dtype})
    return count


def _run_classification(profile: DatasetProfile) -> tuple[RuleResult, int, List[str]]:
    """Rule engine → Ollama (if available) → sklearn fallback."""
    rules = apply_rules(profile)
    classified_count = 0
    review_needed: List[str] = []

    if not rules.unknown:
        return rules, 0, []

    logger.info("Unknown columns (classifier candidates): %s", rules.unknown)

    from services.ollama_classifier import (
        classify_unknown_columns as ollama_classify,
        is_available as ollama_up,
    )
    if ollama_up():
        logger.info("Using Ollama classifier (%s)", __import__("os").environ.get("OLLAMA_MODEL", "qwen3:8b"))
        classified, review_needed = ollama_classify(rules.unknown, profile)
    else:
        logger.info("Ollama unavailable — falling back to sklearn classifier")
        classified, review_needed = sklearn_classify(rules.unknown, profile)

    if classified:
        classified_count = _merge_classified(rules, classified, profile)
        logger.info("Classifier resolved %d column(s)", classified_count)
    if review_needed:
        logger.info("Flagged for review: %s", review_needed)

    return rules, classified_count, review_needed


def _suggest_k_params(rules: RuleResult, row_count: int) -> tuple[int, int]:
    """Rule-based k and suppression_limit based on QI count and dataset size."""
    qi_count = len(rules.categorical_qi) + len(rules.numerical_qi)
    if qi_count >= 4:
        k = 10
    elif qi_count == 3:
        k = 5
    elif qi_count == 2:
        k = 3
    else:
        k = 2

    if row_count < 1000:
        suppression_limit = 20
    elif row_count < 10000:
        suppression_limit = 10
    else:
        suppression_limit = 5

    return k, suppression_limit


def _build_categorical_hierarchies(
    rules: RuleResult,
    profile: "DatasetProfile",
) -> List[Dict[str, Any]]:
    """Call LLM to build generalisation hierarchies for all categorical QI columns."""
    from services.ollama_classifier import build_categorical_hierarchies, is_available

    if not rules.categorical_qi or not is_available():
        return []

    columns = []
    for item in rules.categorical_qi:
        col = item.get("column", "")
        if not col:
            continue
        samples = [
            str(row.get(col, ""))
            for row in profile.sample_rows
            if str(row.get(col, "")).strip()
        ][:10]
        columns.append({"column": col, "samples": samples})

    return build_categorical_hierarchies(columns)


# ---------------------------------------------------------------------------
# Phase 1
# ---------------------------------------------------------------------------

def build_key_identifier_scan(profile: DatasetProfile) -> KeyIdentifierScanResponse:
    """
    Phase 1: profile → classify → scan for key identifier candidates.
    Returns candidates for user confirmation — no technique suggestions yet.
    """
    rules, classified_count, review_needed = _run_classification(profile)

    scan = scan_key_identifiers(rules, profile)

    notes = [
        "Review the candidates below and confirm which columns are key identifiers.",
        "After confirmation, resubmit with 'confirmed_identifiers' to receive technique suggestions.",
    ]
    if review_needed:
        notes.append(_NOTE_REVIEW.format(n=len(review_needed)))

    k, suppression_limit = _suggest_k_params(rules, profile.row_count)

    return KeyIdentifierScanResponse(
        individual_candidates=scan["individual_candidates"],
        composite_candidates=scan["composite_candidates"],
        sensitive_parameters=scan["sensitive_parameters"],
        context_insights=scan["context_insights"],
        notes=notes,
        k=k,
        suppression_limit=suppression_limit,
    )


# ---------------------------------------------------------------------------
# Phase 2
# ---------------------------------------------------------------------------

def build_config_suggestion(
    profile: DatasetProfile,
    confirmed_identifiers: Optional[List[str]] = None,
) -> SuggestConfigResponse:
    """
    Phase 2: profile + confirmed key identifiers → full technique suggestion.
    If confirmed_identifiers is None the call behaves as a single-shot
    rules+classifier pass (backward-compatible with existing callers).
    """
    rules, classified_count, review_needed = _run_classification(profile)

    # Technique enrichment (only when identifiers have been confirmed)
    kit: Dict[str, List[Dict[str, Any]]] = {}
    derivatives: Dict[str, Dict[str, Any]] = {}
    conflict_warnings: List[str] = []
    ola_pending: List[str] = []

    if confirmed_identifiers:
        logger.info("Phase 2: characterizing %d confirmed identifier(s)", len(confirmed_identifiers))
        kit, derivatives, conflict_warnings, ola_pending = suggest_for_confirmed(
            confirmed_identifiers, rules, profile
        )
        if conflict_warnings:
            logger.info("Conflict warnings: %s", conflict_warnings)

    notes = [_NOTE_DEFAULT]
    if classified_count > 0:
        notes.append(_NOTE_CLASSIFIED.format(n=classified_count))
    if review_needed:
        notes.append(_NOTE_REVIEW.format(n=len(review_needed)))
    if ola_pending:
        notes.append(_NOTE_OLA)

    k, suppression_limit = _suggest_k_params(rules, profile.row_count)

    return SuggestConfigResponse(
        suppress=rules.suppress,
        encrypt=rules.encrypt,
        hashing_with_salt=rules.hashing_with_salt,
        masking=rules.masking,
        tokenization=rules.tokenization,
        charcloak=rules.charcloak,
        quasi_identifiers={
            "categorical": rules.categorical_qi,
            "numerical":   rules.numerical_qi,
        },
        sensitive=rules.sensitive,
        not_anonymized=rules.not_anonymized,
        free_text_anonymization=rules.free_text_anonymization,
        notes=notes,
        review_needed=review_needed,
        key_identifier_techniques=kit,
        derivative_columns=derivatives,
        conflict_warnings=conflict_warnings,
        ola_pending=ola_pending,
        k=k,
        suppression_limit=suppression_limit,
    )
