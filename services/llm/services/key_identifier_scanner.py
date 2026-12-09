"""
Phase 1 — Key Identifier Scanner.

Scans all columns and produces:
  - individual_candidates: columns that are direct person identifiers
  - composite_candidates:  sets of quasi-identifier columns that together
                           form a re-identification risk
"""
import re
from typing import Any, Dict, List, Set, Tuple

from models.types import DatasetProfile
from services.context_analyzer import analyze_context
from services.rule_suggester import RuleResult

# Fraction of unique values in sample rows above which a column is treated
# as a high-cardinality key identifier candidate.
_CARDINALITY_THRESHOLD = 0.90

# Minimum sample rows required before the cardinality heuristic fires.
_MIN_ROWS_FOR_CARDINALITY = 5


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _cardinality(col_name: str, profile: DatasetProfile) -> float:
    values = [r.get(col_name, "") for r in profile.sample_rows if r.get(col_name, "").strip()]
    if not values:
        return 0.0
    return len(set(values)) / len(values)


def _technique_hints(action: str) -> List[str]:
    """Return technique hints shown to the user in Phase 1."""
    return {
        "suppress":     ["suppress", "tokenization", "hash (HMAC-SHA-256)"],
        "hash":         ["hash (HMAC-SHA-256)", "charcloak", "suppress"],
        "charcloak":    ["charcloak", "masking (character-class-preserving)"],
        "tokenize":     ["tokenization", "suppress", "masking (position-based)"],
        "encrypt_fpe":  ["fpe (AES-FF1)", "masking (pattern-based)"],
        "encrypt_std":  ["fpe (AES-FF1)", "aes-256-gcm", "masking (position-based)"],
        "free_text_anonymization": ["free_text_anonymization (NER-based in-text redaction)"],
    }.get(action, ["suppress", "hash (HMAC-SHA-256)", "tokenization"])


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


def _direct_identifier_entries(rules: RuleResult) -> List[Tuple[str, str, str]]:
    """Yield (col_name, reason, action) for all rule-classified direct identifiers."""
    entries = []
    for col in rules.suppress:
        entries.append((col, "Rule engine: direct identifier (ID / government ID pattern)", "suppress"))
    for col in rules.hashing_with_salt:
        entries.append((col, "Rule engine: sensitive personal attribute requiring pseudonymisation", "hash"))
    for col in rules.charcloak:
        entries.append((col, "Rule engine: structured financial/regulatory code", "charcloak"))
    for col in rules.free_text_anonymization:
        entries.append((col, "Rule engine: free-text narrative field — PII may be embedded within prose", "free_text_anonymization"))
    for item in rules.tokenization:
        col = item["column"]
        entries.append((col, "Rule engine: tokenizable direct identifier (address / location)", "tokenize"))
    for item in rules.encrypt:
        col = next(iter(item))
        fp = item[col].get("format_preserving", False)
        if fp:
            entries.append((col, "Rule engine: format-sensitive direct identifier requiring FPE", "encrypt_fpe"))
        else:
            entries.append((col, "Rule engine: direct identifier requiring encryption", "encrypt_std"))
    return entries


def _build_composite_candidates(
    rules: RuleResult, profile: DatasetProfile
) -> List[Dict[str, Any]]:
    """
    Identify composite quasi-identifier sets that together enable re-identification.
    Uses classical attack patterns plus a general N-QI catch-all.
    """
    cat_qi = [item["column"] for item in rules.categorical_qi]
    num_qi = [item["column"] for item in rules.numerical_qi]
    all_qi = cat_qi + num_qi

    if len(all_qi) < 2:
        return []

    composites: List[Dict[str, Any]] = []
    covered: Set[str] = set()

    def _first_match(tokens: Set[str]) -> str | None:
        for col in all_qi:
            if any(t in _norm(col) for t in tokens):
                return col
        return None

    dob_col   = _first_match({"dob", "birth", "dateofbirth", "born"})
    zip_col   = _first_match({"zip", "pin", "postal", "pincode", "zipcode", "areacode"})
    gender_col = _first_match({"gender", "sex"})
    name_col  = _first_match({"name", "fullname", "firstname", "lastname"})

    # Sweeney triple: gender + DOB + ZIP  (87 % re-identification in US population)
    if gender_col and dob_col and zip_col:
        cols = sorted({gender_col, dob_col, zip_col})
        covered.update(cols)
        composites.append({
            "columns": cols,
            "reason": (
                "Gender + DOB + ZIP — Sweeney (2000): this triple re-identifies "
                "87 % of the US population; similar rates observed globally"
            ),
            "risk": "critical",
            "suggested_techniques": [
                "k-anonymization via OLA generalization (minimum k=5 recommended) on all columns in this set"
            ],
        })

    # Name + DOB
    if name_col and dob_col and name_col not in covered:
        cols = sorted({name_col, dob_col})
        covered.update(cols)
        composites.append({
            "columns": cols,
            "reason": "Name + DOB uniquely identifies most individuals without additional columns",
            "risk": "high",
            "suggested_techniques": [
                "hash name column (HMAC-SHA-256)",
                "mask DOB to year-only (pattern-based masking)",
                "k-anonymization via OLA if both columns must be retained as QIs",
            ],
        })

    # DOB + ZIP (without gender)
    if dob_col and zip_col and dob_col not in covered:
        cols = sorted({dob_col, zip_col})
        covered.update(cols)
        composites.append({
            "columns": cols,
            "reason": "DOB + ZIP combination enables statistical re-identification in dense population areas",
            "risk": "high",
            "suggested_techniques": [
                "k-anonymization via OLA generalization on both columns"
            ],
        })

    # General catch-all: any remaining 3+ QI columns
    remaining = [c for c in all_qi if c not in covered]
    if len(remaining) >= 3:
        composites.append({
            "columns": sorted(remaining),
            "reason": (
                f"{len(remaining)} quasi-identifier columns present — their combination "
                "increases re-identification risk even without obvious attack patterns"
            ),
            "risk": "medium",
            "suggested_techniques": [
                "k-anonymization via OLA generalization across all QI columns together"
            ],
        })
    elif len(remaining) == 2:
        composites.append({
            "columns": sorted(remaining),
            "reason": "Pair of quasi-identifiers — combined linkage risk warrants review",
            "risk": "low",
            "suggested_techniques": [
                "k-anonymization via OLA generalization, or suppress one column"
            ],
        })

    return composites


def scan_key_identifiers(
    rules: RuleResult, profile: DatasetProfile
) -> Dict[str, Any]:
    """
    Phase 1 entry point.

    Returns a dict with:
      individual_candidates — direct person identifier candidates
      composite_candidates  — QI combination re-identification risk sets
      sensitive_parameters  — sensitive attributes (medical, protected characteristics)
      context_insights      — semantic derivation relationships between present columns
    """
    individual: List[Dict[str, Any]] = []
    seen: Set[str] = set()

    # Rule-engine direct identifiers
    for col, reason, action in _direct_identifier_entries(rules):
        if col in seen:
            continue
        seen.add(col)
        individual.append({
            "column": col,
            "reason": reason,
            "source": "rule_engine",
            "suggested_techniques": _technique_hints(action),
        })

    # ML-classifier direct identifiers not already covered by rules
    # (classifier results are already merged into rules by config_suggester before scan runs)

    # High-cardinality heuristic — catches natural keys missed by rules
    if profile.row_count >= _MIN_ROWS_FOR_CARDINALITY:
        sensitive_set = set(rules.sensitive)
        qi_cols = (
            {item["column"] for item in rules.categorical_qi} |
            {item["column"] for item in rules.numerical_qi}
        )
        for col_name in profile.columns:
            if col_name in seen or col_name in qi_cols or col_name in sensitive_set:
                continue
            card = _cardinality(col_name, profile)
            if card >= _CARDINALITY_THRESHOLD:
                seen.add(col_name)
                individual.append({
                    "column": col_name,
                    "reason": (
                        f"High cardinality ({card:.0%} unique values in sample) — "
                        "likely a natural key identifier not matched by named patterns"
                    ),
                    "source": "cardinality_heuristic",
                    "suggested_techniques": [
                        "suppress", "hash (HMAC-SHA-256)", "tokenization"
                    ],
                })

    # Sensitive parameters — medical, protected characteristics, psychographic
    sensitive_parameters: List[Dict[str, Any]] = []
    for col in rules.sensitive:
        sensitive_parameters.append({
            "column": col,
            "reason": "Rule engine: sensitive personal attribute (medical / protected characteristic)",
            "source": "rule_engine",
            "suggested_techniques": [
                "hash (HMAC-SHA-256)",
                "aes-256-gcm (authorized consumers only)",
                "suppress if no downstream analytical need",
            ],
        })

    composite = _build_composite_candidates(rules, profile)
    context_insights = analyze_context(profile)

    return {
        "individual_candidates": individual,
        "composite_candidates": composite,
        "sensitive_parameters": sensitive_parameters,
        "context_insights": context_insights,
    }
