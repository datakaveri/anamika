import re
from typing import Any, Dict, List

_PHONE_TOKENS    = {"phone", "mobile", "tel", "cell", "fax", "gsm"}
_DATE_TOKENS     = {"date", "dob", "birth", "joining", "expiry", "expiration", "hired", "start", "end"}
_EMAIL_TOKENS    = {"email", "mail"}
_CODE_TOKENS     = {"pan", "ifsc", "iban", "card", "credit", "account", "cvv", "sort", "swift", "bic"}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _looks_like_phone(samples: List[str]) -> bool:
    for s in samples:
        digits = re.sub(r"\D", "", s)
        if 9 <= len(digits) <= 15 and len(s) <= 17:
            return True
    return False


def _looks_like_date(samples: List[str]) -> bool:
    pattern = re.compile(r"\d{1,4}[-/]\d{1,2}[-/]\d{1,4}")
    return any(pattern.search(s) for s in samples)


def _looks_like_email(samples: List[str]) -> bool:
    return any("@" in s for s in samples)


def _looks_like_alphanumeric_code(samples: List[str]) -> bool:
    """Mixed letters+digits, no spaces, length 5–20 — PAN, IFSC, IBAN, card numbers."""
    for s in samples:
        s = s.strip()
        if (5 <= len(s) <= 20
                and re.search(r"[A-Za-z]", s)
                and re.search(r"\d", s)
                and not re.search(r"\s", s)):
            return True
    return False


def determine_masking_variant(
    col_name: str,
    dtype: str,
    samples: List[str],
) -> Dict[str, Any]:
    """
    Return a masking config dict with 'variant' and supporting fields.

    Variants:
      position_based           — positional structure, keep last N chars (phone, account)
      pattern_based            — delimiter-separated, mask selective segments (date, email)
      character_class_preserving — schema-constrained alphanumeric, preserve char class (PAN, IFSC, card)
      fixed_symbol             — full mask, consider suppression
    """
    norm = _norm(col_name)
    clean_samples = [s for s in samples if s.strip()]

    # ── Position-based ──────────────────────────────────────────────────────
    if any(t in norm for t in _PHONE_TOKENS) or _looks_like_phone(clean_samples):
        return {
            "variant": "position_based",
            "keep_last": 4,
            "masking_char": "X",
            "description": "Mask all but last 4 digits — positional structure",
        }

    # ── Pattern-based ────────────────────────────────────────────────────────
    if dtype == "date" or any(t in norm for t in _DATE_TOKENS) or _looks_like_date(clean_samples):
        return {
            "variant": "pattern_based",
            "pattern": "**/**/YYYY",
            "masking_char": "*",
            "description": "Preserve year, mask day and month — delimiter-separated structure",
        }

    if any(t in norm for t in _EMAIL_TOKENS) or _looks_like_email(clean_samples):
        return {
            "variant": "pattern_based",
            "pattern": "****@<domain>",
            "masking_char": "*",
            "description": "Mask local part, preserve domain — delimiter-separated structure",
        }

    # ── Character-class preserving ───────────────────────────────────────────
    if any(t in norm for t in _CODE_TOKENS) or _looks_like_alphanumeric_code(clean_samples):
        return {
            "variant": "character_class_preserving",
            "keep_last": 4,
            "masking_char": "X",
            "description": "Preserve digit/letter class at each position, mask all but last 4 — schema-constrained alphanumeric",
        }

    # ── Fixed-symbol (fallback) ──────────────────────────────────────────────
    return {
        "variant": "fixed_symbol",
        "masking_char": "*",
        "description": "Full fixed-symbol mask — consider suppression if no partial visibility required",
    }
