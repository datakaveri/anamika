import re
from typing import Any, Dict, List, Optional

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


# ---------------------------------------------------------------------------
# New-format masking config (used in the masking list of suggest-config)
# Returns: {masking_char?, characters_to_mask?, regex_patterns?}
# ---------------------------------------------------------------------------

def _infer_date_mask_positions(samples: List[str]) -> List[int]:
    """Return 1-based character positions that should be masked in a date string."""
    for s in samples:
        if re.match(r"\d{4}[-/]\d{2}[-/]\d{2}", s):
            # YYYY-MM-DD → mask month (6,7) and day (9,10), keep year
            return [6, 7, 9, 10]
        if re.match(r"\d{2}[-/]\d{2}[-/]\d{4}", s):
            # DD-MM-YYYY → mask day (1,2) and month (4,5), keep year
            return [1, 2, 4, 5]
        if re.match(r"\d{2}[-/]\d{2}[-/]\d{2}", s):
            # DD-MM-YY → mask day (1,2) and month (4,5)
            return [1, 2, 4, 5]
    return [6, 7, 9, 10]  # default: assume YYYY-MM-DD


def _modal_length(samples: List[str]) -> Optional[int]:
    lengths = [len(s) for s in samples if s]
    return max(set(lengths), key=lengths.count) if lengths else None


def determine_masking_config(
    col_name: str,
    dtype: str,
    samples: List[str],
) -> Dict[str, Any]:
    """
    Return a masking config compatible with the Rust masking engine:
        {
            "masking_char":        str (optional),
            "characters_to_mask":  [int, ...] (optional, 1-based),
            "regex_patterns":      [{type, delimiter|start/end, masking_char?, length?}, ...]
                                   (optional),
        }

    Strategy selection:
    - Email / delimiter-based fields  → regex_patterns
    - Fixed-width fields (phone, date, codes) → characters_to_mask
    - Unknown structure               → masking_char only
    """
    norm = _norm(col_name)
    clean = [s.strip() for s in samples if s.strip()]

    # Email — mask everything before @
    if any(t in norm for t in _EMAIL_TOKENS) or _looks_like_email(clean):
        return {
            "masking_char": "*",
            "regex_patterns": [
                {"type": "before", "delimiter": "@", "masking_char": "*"}
            ],
        }

    # Phone — 10-digit Indian mobile: mask first 6, keep last 4
    if any(t in norm for t in _PHONE_TOKENS) or _looks_like_phone(clean):
        return {
            "masking_char": "X",
            "characters_to_mask": list(range(1, 7)),
        }

    # Date — mask day and month, keep year
    if dtype == "date" or any(t in norm for t in _DATE_TOKENS) or _looks_like_date(clean):
        return {
            "masking_char": "*",
            "characters_to_mask": _infer_date_mask_positions(clean),
        }

    # Alphanumeric codes (PAN=10, IFSC=11, etc.) — mask all but last 4
    if any(t in norm for t in _CODE_TOKENS) or _looks_like_alphanumeric_code(clean):
        length = _modal_length(clean) or 10
        mask_end = max(length - 4, 1)
        return {
            "masking_char": "X",
            "characters_to_mask": list(range(1, mask_end + 1)),
        }

    # Fallback — no structural information, just specify the replacement char
    return {"masking_char": "*"}
