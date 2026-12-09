"""
Phase 2 — Technique Suggester.

For each confirmed key identifier:
  1. Apply characterization rules → candidate TechniqueAssignment list
  2. Apply conflict rules → prune + emit warnings
  3. Detect derivative columns among non-confirmed columns
  4. Block quasi-identifier columns from any transformation (OLA must run first)
"""
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from models.types import DatasetProfile, TechniqueAssignment
from services.masking_variants import determine_masking_variant
from services.rule_suggester import RuleResult

# ---------------------------------------------------------------------------
# Conflict rules: (technique_a, technique_b, technique_to_remove)
# ---------------------------------------------------------------------------
_CONFLICTS: List[Tuple[str, str, str]] = [
    ("hash",     "tokenization", "tokenization"),
    ("hash",     "fpe",          "fpe"),
    ("fpe",      "tokenization", "tokenization"),
    ("fpe",      "aes_gcm",      "aes_gcm"),
]

# ---------------------------------------------------------------------------
# Token sets used for characterization decisions
# ---------------------------------------------------------------------------
_OPAQUE_ID_TOKENS   = {"id", "uuid", "guid", "aadhaar", "ssn", "passport", "license",
                        "nric", "pesel", "bsn", "tin", "ein", "voter"}
_GOVT_ID_TOKENS     = {"aadhaar", "ssn", "passport", "license", "nric", "voter",
                        "pesel", "bsn", "tin", "ein", "medicare", "nhsnumber"}
_NL_TOKENS          = {"name", "firstname", "lastname", "fullname", "surname",
                        "diagnosis", "disease", "condition", "illness", "allergy",
                        "medication", "notes", "comments", "description"}
_SCHEMA_FORMAT_TOKENS = {"email", "phone", "mobile", "pan", "ifsc", "iban",
                          "card", "credit", "account", "sortcode", "swift"}
_HIGH_SENSITIVITY   = {"salary", "income", "wage", "compensation", "bonus",
                        "religion", "caste", "ethnicity", "race",
                        "sexualorientation", "genderidentity",
                        "hivstatus", "mentalhealth", "disability"}

# Known semantic derivation relationships: derivative_token → source_tokens
_DERIVATIVE_PATTERNS: Dict[str, List[str]] = {
    "age":          ["birth", "dob", "dateofbirth"],
    "birthyear":    ["birth", "dob", "dateofbirth"],
    "birthmonth":   ["birth", "dob", "dateofbirth"],
    "agegroup":     ["birth", "dob", "dateofbirth", "age"],
    "emaildomain":  ["email"],
    "domain":       ["email"],
    "last4":        ["phone", "mobile", "card", "credit", "account"],
    "initial":      ["name", "firstname", "lastname"],
    "nameinitial":  ["name", "firstname", "lastname"],
    "firstinitial": ["firstname", "name"],
    "lastinitial":  ["lastname", "name"],
    "zipprefix":    ["zip", "pincode", "postal"],
}

# Suffixes that mark a column as a derivative of another
_DERIVATIVE_SUFFIXES = {"_hash", "_hashed", "_masked", "_anonymized",
                         "_encrypted", "_token", "_tokenized", "_pseudonym"}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _samples_for(col: str, profile: DatasetProfile) -> List[str]:
    return [r.get(col, "") for r in profile.sample_rows if r.get(col, "").strip()][:5]


def _infer_action(col: str, rules: RuleResult) -> str:
    if col in rules.suppress:
        return "suppress"
    if col in rules.hashing_with_salt:
        return "hash"
    if col in rules.charcloak:
        return "charcloak"
    if col in rules.sensitive:
        return "sensitive"
    if col in rules.free_text_anonymization:
        return "free_text_anonymization"
    for item in rules.masking:
        if item.get("column") == col:
            return "mask"
    for item in rules.tokenization:
        if item.get("column") == col:
            return "tokenize"
    for item in rules.encrypt:
        col_name = next(iter(item))
        if col_name == col:
            return "encrypt_fpe" if item[col_name].get("format_preserving") else "encrypt_std"
    return "unknown"


# ---------------------------------------------------------------------------
# Characterization
# ---------------------------------------------------------------------------

def _characterize(
    col: str,
    stats,
    samples: List[str],
    action: str,
) -> List[TechniqueAssignment]:
    """
    Apply characterization rules and return candidate techniques (pre-conflict-check).
    Multiple techniques are emitted when they serve different pipeline stages.
    """
    # Free-text narrative fields get their own dedicated technique — PII is embedded
    # within otherwise-useful prose, so none of the whole-column transforms below apply.
    if action == "free_text_anonymization":
        return [TechniqueAssignment(
            technique="free_text_anonymization",
            reason=(
                "Free-text narrative field — PII may be embedded within otherwise "
                "useful prose; engine runs NER-based in-text redaction instead of "
                "transforming or dropping the whole column"
            ),
        )]

    norm = _norm(col)
    techniques: List[TechniqueAssignment] = []

    is_opaque_id     = any(t in norm for t in _OPAQUE_ID_TOKENS) or action == "suppress"
    is_govt_id       = any(t in norm for t in _GOVT_ID_TOKENS)
    is_natural_lang  = any(t in norm for t in _NL_TOKENS)
    has_schema_fmt   = any(t in norm for t in _SCHEMA_FORMAT_TOKENS) or action in ("encrypt_fpe", "charcloak")
    # sensitive action means medical/protected-characteristic — treat as high-sensitivity
    is_high_sens     = any(t in norm for t in _HIGH_SENSITIVITY) or action in ("hash", "sensitive")
    is_sensitive_attr = action == "sensitive"

    # ── SUPPRESS ──────────────────────────────────────────────────────────────
    # Opaque ID with no analytical value, OR government ID so specific that
    # even a coarsened form risks singling out individuals.
    # Sensitive parameters are NOT suppressed by default — they have analytical value.
    if (is_opaque_id or is_govt_id) and not is_sensitive_attr:
        techniques.append(TechniqueAssignment(
            technique="suppress",
            reason=(
                "Direct identifier with no generalization hierarchy and no analytical value"
                if is_opaque_id
                else "Government-issued identifier — even coarsened form risks singling out individuals"
            ),
        ))

    # ── HASH ──────────────────────────────────────────────────────────────────
    # Direct identifier needed for record linkage; original must never be recoverable.
    # Also applied to sensitive parameters for pseudonymisation.
    # Not for government IDs (too risky to link even pseudonymously).
    if not is_govt_id and (action in ("suppress", "hash", "sensitive") or is_high_sens):
        techniques.append(TechniqueAssignment(
            technique="hash",
            algorithm="HMAC-SHA-256",
            reason=(
                "Sensitive attribute pseudonymisation — hashed form enables record linkage "
                "without exposing raw value"
                if is_sensitive_attr
                else "Direct identifier for cross-dataset record linkage — original must not be recoverable"
            ),
        ))

    # ── CHARCLOAK ─────────────────────────────────────────────────────────────
    # Human-readable string feeding downstream ML / NLP pipeline.
    if is_natural_lang or action == "charcloak":
        techniques.append(TechniqueAssignment(
            technique="charcloak",
            reason=(
                "Human-readable personal attribute feeding downstream NLP/ML pipeline — "
                "lexical structure preserved, actual value destroyed"
            ),
        ))

    # ── FPE (AES-FF1) ─────────────────────────────────────────────────────────
    # Must remain joinable across datasets or pass schema format validation.
    # Not for sensitive parameters — they don't need format preservation.
    if has_schema_fmt and action not in ("suppress", "hash", "sensitive"):
        techniques.append(TechniqueAssignment(
            technique="fpe",
            algorithm="AES-FF1",
            reason=(
                "Direct identifier requiring format preservation for cross-dataset joins "
                "or downstream schema validation"
            ),
        ))

    # ── AES-256-GCM ───────────────────────────────────────────────────────────
    # High-sensitivity content, known authorized consumer.
    # Explicitly recommended for sensitive parameters (diagnosis, religion, etc.).
    # ONLY after k-anonymization — never before.
    if action in ("encrypt_std", "sensitive") or (is_high_sens and not is_opaque_id and not has_schema_fmt):
        techniques.append(TechniqueAssignment(
            technique="aes_gcm",
            algorithm="AES-256-GCM",
            reason=(
                "Sensitive personal attribute — encrypt for authorized downstream consumers only"
                if is_sensitive_attr
                else "High-sensitivity content column for a known authorized downstream consumer"
            ),
            constraint="Apply only after k-anonymization has completed — never before",
        ))

    # ── TOKENIZATION ──────────────────────────────────────────────────────────
    # Recovery must be possible but only under audited, access-controlled conditions.
    # Not for government IDs or sensitive parameters (sensitive data should not be tokenized
    # — tokenization vault itself becomes a high-value target).
    if not is_govt_id and not is_sensitive_attr and action in ("suppress", "tokenize", "unknown"):
        techniques.append(TechniqueAssignment(
            technique="tokenization",
            reason=(
                "Direct identifier where recovery must be possible under "
                "audited, access-controlled conditions"
            ),
        ))

    # ── MASKING ───────────────────────────────────────────────────────────────
    # Defined internal structure with separable sensitive and non-sensitive portions.
    variant_cfg = determine_masking_variant(col, stats.dtype if stats else "unknown", samples)
    # Emit masking only if the structure is meaningful (not fixed_symbol for charcloak conflict)
    if variant_cfg["variant"] != "fixed_symbol" or not is_natural_lang:
        mask_kwargs = {k: v for k, v in variant_cfg.items() if k != "description"}
        techniques.append(TechniqueAssignment(
            technique="masking",
            reason=(
                "Defined internal structure with separable sensitive and "
                f"non-sensitive portions — {variant_cfg['description']}"
            ),
            **mask_kwargs,
        ))

    return techniques


# ---------------------------------------------------------------------------
# Conflict enforcement
# ---------------------------------------------------------------------------

def _apply_conflicts(
    col: str, techniques: List[TechniqueAssignment]
) -> Tuple[List[TechniqueAssignment], List[str]]:
    names = {t.technique for t in techniques}
    to_remove: Set[str] = set()
    warnings: List[str] = []

    for a, b, remove in _CONFLICTS:
        if a in names and b in names:
            to_remove.add(remove)
            warnings.append(
                f"'{col}': '{a}' and '{b}' cannot coexist — '{remove}' removed"
            )

    # charcloak + fixed-symbol masking conflict
    has_charcloak = "charcloak" in names
    has_fixed = any(
        t.technique == "masking" and t.variant == "fixed_symbol"
        for t in techniques
    )
    if has_charcloak and has_fixed:
        warnings.append(
            f"'{col}': 'charcloak' and 'fixed-symbol masking' cannot coexist — "
            "fixed-symbol masking removed"
        )
        pruned = [
            t for t in techniques
            if not (t.technique == "masking" and t.variant == "fixed_symbol")
            and t.technique not in to_remove
        ]
        return pruned, warnings

    return [t for t in techniques if t.technique not in to_remove], warnings


# ---------------------------------------------------------------------------
# Derivative detection
# ---------------------------------------------------------------------------

def _detect_derivatives(
    confirmed: List[str],
    all_columns: List[str],
    profile: DatasetProfile,
) -> Dict[str, Dict[str, Any]]:
    """
    Find columns that are computationally or semantically derived from a
    confirmed key identifier.
    """
    confirmed_set = set(confirmed)
    confirmed_norms = {_norm(c): c for c in confirmed}
    derivatives: Dict[str, Dict[str, Any]] = []

    for col in all_columns:
        if col in confirmed_set:
            continue
        norm = _norm(col)
        raw = col.lower()

        # 1. Suffix-based: column name ends with a derivative suffix
        for suffix in _DERIVATIVE_SUFFIXES:
            base = norm.replace(suffix.lstrip("_"), "").rstrip("_")
            for cn, orig in confirmed_norms.items():
                if base and (base in cn or cn in base):
                    derivatives.append((col, orig,
                        f"Name pattern '{col}' suggests it is a transformed derivative of '{orig}'",
                        "suppress"))
                    break
            else:
                continue
            break

        # 2. Semantic patterns: known derivation relationships
        for deriv_token, source_tokens in _DERIVATIVE_PATTERNS.items():
            if deriv_token in norm:
                for src_token in source_tokens:
                    matching_confirmed = [
                        orig for cn, orig in confirmed_norms.items()
                        if src_token in cn
                    ]
                    if matching_confirmed:
                        source_col = matching_confirmed[0]
                        derivatives.append((col, source_col,
                            f"'{col}' is semantically derivable from confirmed key identifier '{source_col}'",
                            "suppress_or_generalize"))
                        break

        # 3. Prefix/substring overlap: column name is a near-subset of a confirmed identifier
        for cn, orig in confirmed_norms.items():
            if len(norm) >= 4 and norm != cn and (norm in cn or cn in norm):
                derivatives.append((col, orig,
                    f"'{col}' shares significant name overlap with confirmed identifier '{orig}'",
                    "review"))
                break

    # Deduplicate by derivative column name (keep first match)
    seen: Set[str] = set()
    result: Dict[str, Dict[str, Any]] = {}
    for col, source, reason, technique in derivatives:
        if col in seen:
            continue
        seen.add(col)
        result[col] = {
            "derived_from": source,
            "reason": reason,
            "suggested_technique": technique,
        }

    return result


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def suggest_for_confirmed(
    confirmed_identifiers: List[str],
    rules: RuleResult,
    profile: DatasetProfile,
) -> Tuple[Dict[str, List[Dict]], Dict[str, Dict], List[str], List[str]]:
    """
    Returns:
        key_identifier_techniques  — {col: [technique_dict, ...]}
        derivative_columns         — {col: {derived_from, reason, suggested_technique}}
        conflict_warnings          — list of human-readable conflict resolution notes
        ola_pending                — QI columns blocked until OLA generalization runs
    """
    qi_cols: Set[str] = (
        {item["column"] for item in rules.categorical_qi} |
        {item["column"] for item in rules.numerical_qi}
    )
    sensitive_cols: Set[str] = set(rules.sensitive)

    key_identifier_techniques: Dict[str, List[Dict]] = {}
    conflict_warnings: List[str] = []
    ola_pending: List[str] = []
    # Columns excluded from transformation (returned as a separate note)
    untouchable: List[str] = []

    for col in confirmed_identifiers:
        # Sensitive parameters must NOT be transformed — data minimisation applies.
        # Hashing a column with 2–3 possible values (e.g. HIV Status) is meaningless.
        # The right answer is: exclude from the shared dataset entirely.
        if col in sensitive_cols:
            untouchable.append(col)
            conflict_warnings.append(
                f"'{col}' is a sensitive parameter (medical/protected characteristic) — "
                "no transformation suggested. Apply data minimisation: exclude from the "
                "shared dataset or gate behind a separate data access agreement."
            )
            continue

        # QI columns must not be transformed before OLA runs
        if col in qi_cols:
            ola_pending.append(col)
            conflict_warnings.append(
                f"'{col}' is a quasi-identifier — no transformation applied until "
                "OLA generalization has completed"
            )
            continue

        stats = profile.columns.get(col)
        samples = _samples_for(col, profile)
        action = _infer_action(col, rules)

        raw = _characterize(col, stats, samples, action)
        pruned, warnings = _apply_conflicts(col, raw)
        conflict_warnings.extend(warnings)

        key_identifier_techniques[col] = [t.to_dict() for t in pruned]

    # Also flag any QI columns that weren't in confirmed_identifiers
    for qi_col in qi_cols:
        if qi_col not in confirmed_identifiers and qi_col not in ola_pending:
            ola_pending.append(qi_col)

    all_cols = list(profile.columns.keys())
    derivative_columns = _detect_derivatives(confirmed_identifiers, all_cols, profile)

    return key_identifier_techniques, derivative_columns, conflict_warnings, ola_pending
