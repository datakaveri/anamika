import json
import logging
import os
from typing import Dict, List

import requests

from models.types import DatasetProfile

logger = logging.getLogger(__name__)

VALID_ACTIONS = {
    "suppress",
    "encrypt_standard",
    "encrypt_fpe",
    "hash",
    "mask",
    "tokenize",
    "charcloak",
    "quasi_categorical",
    "quasi_numerical",
    "ignore",
}

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"

SYSTEM_PROMPT = (
    "You are a data privacy expert. Given a list of dataset columns with their types and sample values, "
    "classify each column with one of these actions: "
    "suppress, encrypt_standard, encrypt_fpe, hash, mask, tokenize, charcloak, "
    "quasi_categorical, quasi_numerical, ignore.\n\n"
    "Guidelines:\n"
    "- suppress: direct identifiers (IDs, government IDs)\n"
    "- encrypt_standard: sensitive fields like phone numbers\n"
    "- encrypt_fpe: fields needing format-preserving encryption like email\n"
    "- hash: sensitive personal attributes like medical conditions, financial data, names\n"
    "- mask: dates and partially visible fields\n"
    "- tokenize: address-like fields\n"
    "- charcloak: financial codes (IFSC, PAN, IBAN)\n"
    "- quasi_categorical: categorical quasi-identifiers (gender, city, occupation)\n"
    "- quasi_numerical: numerical quasi-identifiers (age, income range)\n"
    "- ignore: non-sensitive fields\n\n"
    "Return JSON: { \"classifications\": [{\"column\": \"...\", \"action\": \"...\"}] }\n"
    "Only include columns where the action is one of the valid actions listed above."
)


def classify_unknown_columns(
    unknown_cols: List[str], profile: DatasetProfile
) -> Dict[str, str]:
    api_key = os.environ.get("GROQ_API_KEY", "")
    if not api_key:
        return {}

    model = os.environ.get("GROQ_MODEL", "llama-3.1-8b-instant")
    timeout = int(os.environ.get("GROQ_TIMEOUT", "30"))

    columns_payload = []
    for col_name in unknown_cols:
        stats = profile.columns.get(col_name)
        dtype = stats.dtype if stats else "unknown"
        samples = [
            str(row.get(col_name, ""))
            for row in profile.sample_rows
            if row.get(col_name, "").strip() != ""
        ][:5]
        columns_payload.append({"column": col_name, "type": dtype, "samples": samples})

    user_message = json.dumps({"columns": columns_payload})

    try:
        response = requests.post(
            GROQ_API_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user_message},
                ],
                "response_format": {"type": "json_object"},
                "temperature": 0,
            },
            timeout=timeout,
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        classifications = parsed.get("classifications", [])

        result: Dict[str, str] = {}
        for item in classifications:
            col = item.get("column", "")
            action = item.get("action", "")
            if col and action in VALID_ACTIONS:
                result[col] = action
        return result

    except Exception as exc:
        logger.warning("LLM classification failed, falling back to rules-only: %s", exc)
        return {}
