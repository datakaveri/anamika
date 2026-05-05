import logging
from typing import Any, Dict, List

logger = logging.getLogger(__name__)

from models.types import DatasetProfile, SuggestConfigResponse
from services.local_classifier import classify_unknown_columns
from services.rule_suggester import RuleResult, apply_rules

_NOTE_DEFAULT = "Suggested identifiers based on re-identification risk and utility."
_NOTE_CLASSIFIED = "Local classifier identified {n} column(s) not matched by rules."
_NOTE_REVIEW = "{n} column(s) could not be auto-classified. Manual review recommended."


def _merge_classified(
    rules: RuleResult, classified: Dict[str, str], profile: DatasetProfile
) -> int:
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
            rules.masking.append({"column": col_name, "masking_char": "*"})
        elif action == "tokenize":
            rules.tokenization.append({"column": col_name, "prefix": "TK-", "digits": 8})
        elif action == "charcloak":
            rules.charcloak.append(col_name)
        elif action == "quasi_categorical":
            rules.categorical_qi.append({"column": col_name})
        elif action == "quasi_numerical":
            rules.numerical_qi.append({"column": col_name, "type": dtype})
    return count


def build_config_suggestion(profile: DatasetProfile) -> SuggestConfigResponse:
    rules = apply_rules(profile)

    classified_count = 0
    review_needed: List[str] = []

    if rules.unknown:
        logger.info("Unknown columns (classifier candidates): %s", rules.unknown)
        classified, review_needed = classify_unknown_columns(rules.unknown, profile)
        if classified:
            classified_count = _merge_classified(rules, classified, profile)
            logger.info("Classifier resolved %d column(s)", classified_count)
        if review_needed:
            logger.info("Flagged for review: %s", review_needed)

    notes = [_NOTE_DEFAULT]
    if classified_count > 0:
        notes.append(_NOTE_CLASSIFIED.format(n=classified_count))
    if review_needed:
        notes.append(_NOTE_REVIEW.format(n=len(review_needed)))

    return SuggestConfigResponse(
        suppress=rules.suppress,
        encrypt=rules.encrypt,
        hashing_with_salt=rules.hashing_with_salt,
        masking=rules.masking,
        tokenization=rules.tokenization,
        charcloak=rules.charcloak,
        quasi_identifiers={
            "categorical": rules.categorical_qi,
            "numerical": rules.numerical_qi,
        },
        notes=notes,
        review_needed=review_needed,
    )
