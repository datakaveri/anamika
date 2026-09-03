import re
from dataclasses import dataclass, field
from typing import Any, Dict, List

from models.types import DatasetProfile
from services.masking_variants import determine_masking_config

# Government-issued IDs — suppress entirely (no analytical value, re-identification risk
# even from a coarsened form). Only truly government-issued identifiers go here.
SUPPRESS_TOKENS = {
    "aadhaar", "ssn", "passport", "voterid", "drivinglicense",
    "nric", "pesel", "bsn", "medicare", "nhsnumber",
}

# Personal names — hash (pseudonymisation; hash preserves cross-dataset linkage).
# NOT suppressed — hashed name lets you link records without exposing the raw value.
HASH_NAME_TOKENS = {
    "name", "firstname", "lastname", "fullname", "surname", "middlename",
}

# Sensitive parameters — not direct identifiers, but reveal private facts about
# a person. Medical diagnoses, protected characteristics, psychographic attributes.
SENSITIVE_TOKENS = {
    "disease", "diagnosis", "condition", "illness", "allergy",
    "medication", "prescription", "hivstatus", "mentalhealth",
    "disability", "caste", "religion", "ethnicity", "race",
    "sexualorientation", "genderidentity",
}

# Income/salary — dtype-aware routing:
#   int / float  → numerical quasi-identifier (range-based re-identification risk)
#   string/other → sensitive parameter (e.g. salary bands stored as text)
INCOME_TOKENS = {"salary", "income", "wage", "compensation", "bonus", "ctc"}

# Opaque secrets — no analytical value, must be hashed or dropped entirely.
HASH_TOKENS = {"password", "credential", "secret", "otp"}

QUASI_IDENTIFIER_TOKENS = {"age", "gender", "sex", "zipcode", "pincode"}
STD_ENCRYPT_TOKENS = {"phone", "mobile"}  # kept for any other callers; routing overridden below
FPE_ENCRYPT_TOKENS = {"email"}
MASKING_TOKENS = {"birth", "dateofbirth"}
# Street-level address fields — suppress (precise enough to identify a household)
SUPPRESS_ADDRESS_TOKENS = {"address", "street", "housenumber", "houseno", "locality", "landmark", "doorno"}
# Broader geographic fields — not anonymized (district/mandal/city/state are QI candidates
# but categorical QI is disabled for now; leave them as-is)
GEO_AREA_TOKENS = {"district", "mandal", "taluk", "tehsil", "block", "village", "city", "state", "province", "region", "zone"}
CHARCLOAK_TOKENS = {"ifsc", "pan", "iban"}
# Long free-text/narrative fields — PII (names, phones, addresses) is often embedded
# within otherwise-useful prose. Redact in-text rather than suppressing the whole column.
FREE_TEXT_TOKENS = {"complaint", "complaints", "grievance", "remark", "remarks", "feedback", "comment", "comments"}


@dataclass
class RuleResult:
    suppress: List[str] = field(default_factory=list)
    encrypt: List[Dict[str, Any]] = field(default_factory=list)
    hashing_with_salt: List[str] = field(default_factory=list)
    masking: List[Dict[str, Any]] = field(default_factory=list)
    tokenization: List[Dict[str, Any]] = field(default_factory=list)
    charcloak: List[str] = field(default_factory=list)
    categorical_qi: List[Dict[str, Any]] = field(default_factory=list)
    numerical_qi: List[Dict[str, Any]] = field(default_factory=list)
    sensitive: List[str] = field(default_factory=list)
    not_anonymized: List[str] = field(default_factory=list)
    free_text_anonymization: List[str] = field(default_factory=list)
    unknown: List[str] = field(default_factory=list)


def _normalize(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _match_tokens(normalized: str, token_set: set) -> bool:
    return any(token in normalized for token in token_set)


def _is_generic_id(normalized: str) -> bool:
    """True for columns that are system/application IDs (not government IDs).
    Matches: exactly 'id'/'uuid'/'guid', or names ending with 'id'/'uuid'
    with a meaningful prefix (length >= 6 to avoid 'valid', 'fluid', etc.)."""
    if normalized in {"id", "uuid", "guid"}:
        return True
    if len(normalized) >= 6 and normalized.endswith("id"):
        return True
    if len(normalized) >= 8 and normalized.endswith("uuid"):
        return True
    return False


def apply_rules(profile: DatasetProfile) -> RuleResult:
    result = RuleResult()

    for col_name, stats in profile.columns.items():
        norm = _normalize(col_name)

        if _match_tokens(norm, SUPPRESS_TOKENS):
            result.suppress.append(col_name)
        elif _match_tokens(norm, HASH_NAME_TOKENS):
            result.suppress.append(col_name)
        elif _is_generic_id(norm):
            result.hashing_with_salt.append(col_name)
        elif _match_tokens(norm, MASKING_TOKENS):
            samples = [
                str(row.get(col_name, ""))
                for row in profile.sample_rows
                if str(row.get(col_name, "")).strip()
            ][:5]
            cfg = determine_masking_config(col_name, stats.dtype, samples)
            result.masking.append({"column": col_name, **cfg})
        elif _match_tokens(norm, FREE_TEXT_TOKENS):
            result.free_text_anonymization.append(col_name)
        elif _match_tokens(norm, SUPPRESS_ADDRESS_TOKENS):
            result.suppress.append(col_name)
        elif _match_tokens(norm, GEO_AREA_TOKENS):
            result.not_anonymized.append(col_name)
        elif _match_tokens(norm, CHARCLOAK_TOKENS):
            result.charcloak.append(col_name)
        elif _match_tokens(norm, SENSITIVE_TOKENS):
            result.sensitive.append(col_name)
        elif _match_tokens(norm, INCOME_TOKENS):
            # Numeric salary → QI (range attacks); text salary bands → sensitive
            if stats.dtype in {"int", "float"}:
                result.numerical_qi.append({"column": col_name, "type": stats.dtype})
            else:
                result.sensitive.append(col_name)
        elif _match_tokens(norm, HASH_TOKENS):
            result.hashing_with_salt.append(col_name)
        elif _match_tokens(norm, FPE_ENCRYPT_TOKENS):
            result.encrypt.append({col_name: {"format_preserving": True}})
        elif _match_tokens(norm, STD_ENCRYPT_TOKENS):
            result.suppress.append(col_name)
        elif _match_tokens(norm, QUASI_IDENTIFIER_TOKENS):
            if stats.dtype in {"int", "float"}:
                result.numerical_qi.append({"column": col_name, "type": stats.dtype})
            else:
                # Categorical QI (gender, zipcode, etc.) — not anonymized for now;
                # hierarchy building is in place and can be re-enabled later.
                result.not_anonymized.append(col_name)
        else:
            result.unknown.append(col_name)

    return result
