import logging
import os
from typing import Any, Dict

logger = logging.getLogger(__name__)

from models.types import DatasetProfile, SuggestConfigResponse
from services.llm_classifier import classify_unknown_columns
from services.rule_suggester import RuleResult, apply_rules

_NOTE_DEFAULT = "Suggested identifiers based on re-identification risk and utility."
_NOTE_LLM = "LLM classified {n} column(s) not matched by rules."


def _merge_llm_results(
    rules: RuleResult, llm_results: Dict[str, str], profile: DatasetProfile
) -> int:
    count = 0
    for col_name, action in llm_results.items():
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
        # "ignore" → omitted from output
    return count


def build_config_suggestion(profile: DatasetProfile) -> SuggestConfigResponse:
    rules = apply_rules(profile)

    llm_count = 0
    if rules.unknown:
        logger.info("Unknown columns (LLM candidates): %s", rules.unknown)
        if os.environ.get("GROQ_API_KEY", ""):
            logger.info("GROQ_API_KEY set — calling Groq for %d column(s)", len(rules.unknown))
            llm_results = classify_unknown_columns(rules.unknown, profile)
            logger.info("Groq returned classifications: %s", llm_results)
            if llm_results:
                llm_count = _merge_llm_results(rules, llm_results, profile)
        else:
            logger.info("GROQ_API_KEY not set — skipping LLM, unknown columns dropped")

    notes = [_NOTE_DEFAULT]
    if llm_count > 0:
        notes.append(_NOTE_LLM.format(n=llm_count))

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
    )
