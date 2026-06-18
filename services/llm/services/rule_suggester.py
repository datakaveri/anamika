import re
from dataclasses import dataclass, field
from typing import Any, Dict, List

from models.types import DatasetProfile

# Direct identifiers — columns that on their own identify a specific individual.
# Names are direct identifiers: full name + one other column usually re-identifies.
DIRECT_IDENTIFIER_TOKENS = {
    "id", "uuid", "aadhaar", "customerid",
    "name", "firstname", "lastname", "fullname", "surname",
}

# Sensitive parameters — not direct identifiers, but reveal private facts about
# a person. Medical diagnoses, protected characteristics, psychographic attributes.
# These warrant hash + encryption rather than suppress/tokenize.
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
STD_ENCRYPT_TOKENS = {"phone", "mobile"}
FPE_ENCRYPT_TOKENS = {"email"}
MASKING_TOKENS = {"birth", "dateofbirth"}
TOKENIZATION_TOKENS = {"address", "street"}
CHARCLOAK_TOKENS = {"ifsc", "pan", "iban"}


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
    unknown: List[str] = field(default_factory=list)


def _normalize(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _match_tokens(normalized: str, token_set: set) -> bool:
    return any(token in normalized for token in token_set)


def apply_rules(profile: DatasetProfile) -> RuleResult:
    result = RuleResult()

    for col_name, stats in profile.columns.items():
        norm = _normalize(col_name)

        if _match_tokens(norm, DIRECT_IDENTIFIER_TOKENS):
            result.suppress.append(col_name)
        elif _match_tokens(norm, MASKING_TOKENS):
            result.masking.append({"column": col_name, "masking_char": "*"})
        elif _match_tokens(norm, TOKENIZATION_TOKENS):
            result.tokenization.append({"column": col_name, "prefix": "TK-", "digits": 8})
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
            result.encrypt.append({col_name: {"format_preserving": False}})
        elif _match_tokens(norm, QUASI_IDENTIFIER_TOKENS):
            if stats.dtype in {"int", "float"}:
                result.numerical_qi.append({"column": col_name, "type": stats.dtype})
            else:
                result.categorical_qi.append({"column": col_name})
        else:
            result.unknown.append(col_name)

    return result
