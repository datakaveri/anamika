import json
import logging
import os
from typing import Any, Dict, List, Optional, Tuple

import requests

from models.types import DatasetProfile

logger = logging.getLogger(__name__)

OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL    = os.environ.get("OLLAMA_MODEL", "qwen3:8b")
OLLAMA_TIMEOUT  = int(os.environ.get("OLLAMA_TIMEOUT", "60"))

VALID_ACTIONS = {
    "suppress", "hash", "encrypt_fpe", "encrypt_standard", "charcloak",
    "tokenize", "mask", "quasi_categorical", "quasi_numerical", "sensitive", "ignore",
}

_CLASSIFY_SYSTEM = """\
You are a data privacy classifier for a privacy-as-a-service platform.

Given dataset columns with their types and sample values, classify each column's
privacy action. Output ONLY valid JSON — no prose, no markdown fences.

Output format:
{"classifications": [{"column": "col_name", "action": "ACTION", "reason": "brief reason"}]}

ACTION must be exactly one of:
  suppress         — direct identifiers: IDs, government IDs (Aadhaar, PAN, passport, SSN)
  hash             — names, personal attributes needing pseudonymisation
  encrypt_fpe      — format-sensitive fields: email, phone (output must match input format)
  encrypt_standard — other sensitive contact/account details
  charcloak        — financial codes: IFSC, PAN, IBAN, card numbers
  tokenize         — addresses, composite location fields
  mask             — dates, fields needing partial visibility
  quasi_categorical — categorical quasi-identifiers: gender, city, occupation, blood group
  quasi_numerical  — numerical quasi-identifiers: age as integer, income as number
  sensitive        — sensitive attributes that MUST NOT be transformed: medical diagnosis,
                     HIV status, caste, religion, sexual orientation — apply data minimisation
  ignore           — non-sensitive: product names, timestamps, non-personal data

Rules:
1. Classify by ACTUAL VALUES first, column name second.
   If "SSN_Number" contains 12-digit values → classify as Aadhaar → suppress.
2. Sensitive attributes (diagnosis, HIV, religion, caste) → always "sensitive", never "hash".
3. If salary/income is an integer or float → "quasi_numerical".
   If it is a string (e.g. "5-10 LPA") → "sensitive".
4. Every column in the input must appear in the output.
"""

_CHAT_SYSTEM = """\
You are a privacy analyst assistant for a data anonymisation platform called SPIDEr.

You have been given the privacy analysis of a dataset. Your job is to:
- Explain privacy decisions in plain language when asked
- Suggest corrections when the user identifies mistakes
- Answer questions about why a column received a particular treatment
- Flag any concerns the user raises about the analysis

Keep answers concise (2-4 sentences) and non-technical unless the user asks for detail.
Avoid jargon — explain techniques in terms of what happens to the data.

When the user asks you to change a classification, respond with:
1. A brief explanation of why the original classification was made
2. Whether you agree with the change
3. A structured "updates" block with the corrected classification

ALWAYS end your response with a <followups> block containing 2-3 short follow-up
questions the user might naturally ask next, as a JSON array.

Example full response format:
---
Age is a quasi-identifier because it cannot identify someone alone, but combined
with gender and city it can narrow down to a small group.

<followups>["What other columns combine with age to create risk?", "What does generalisation do to age values?", "Can I keep age as-is if I remove other QIs?"]</followups>

---
If suggesting updates, include BOTH blocks:
<updates>
{"column": "col_name", "new_action": "ACTION", "reason": "user-requested override"}
</updates>
<followups>["follow-up 1", "follow-up 2"]</followups>
"""


def is_available() -> bool:
    try:
        resp = requests.get(f"{OLLAMA_BASE_URL}/api/tags", timeout=5)
        return resp.status_code == 200
    except Exception:
        return False


def _post_chat(
    messages: List[Dict[str, str]],
    *,
    force_json: bool = False,
    model: Optional[str] = None,
    timeout: Optional[int] = None,
) -> str:
    payload: Dict[str, Any] = {
        "model": model or OLLAMA_MODEL,
        "messages": messages,
        "stream": False,
        "options": {"temperature": 0},
    }
    if force_json:
        payload["format"] = "json"

    resp = requests.post(
        f"{OLLAMA_BASE_URL}/api/chat",
        json=payload,
        timeout=timeout or OLLAMA_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json()["message"]["content"]


def classify_unknown_columns(
    unknown_cols: List[str], profile: DatasetProfile
) -> Tuple[Dict[str, str], List[str]]:
    """
    Drop-in replacement for local_classifier.classify_unknown_columns.
    Returns (classified: col→action, review_needed: [col, ...]).
    """
    if not unknown_cols:
        return {}, []

    columns_data = []
    for col_name in unknown_cols:
        stats = profile.columns.get(col_name)
        dtype = stats.dtype if stats else "unknown"
        samples = [
            str(row.get(col_name, ""))
            for row in profile.sample_rows
            if str(row.get(col_name, "")).strip()
        ][:5]
        columns_data.append({"column": col_name, "type": dtype, "samples": samples})

    user_msg = json.dumps({"columns": columns_data}, indent=2)

    try:
        raw = _post_chat(
            [
                {"role": "system", "content": _CLASSIFY_SYSTEM},
                {"role": "user",   "content": user_msg},
            ],
            force_json=True,
        )
        parsed = json.loads(raw)
        classifications = parsed.get("classifications", [])

        result: Dict[str, str] = {}
        classified_set: set = set()
        for item in classifications:
            col    = item.get("column", "")
            action = item.get("action", "")
            if col in unknown_cols and action in VALID_ACTIONS:
                result[col] = action
                classified_set.add(col)
                logger.info("  Ollama: %s → %s", col, action)

        review_needed = [c for c in unknown_cols if c not in classified_set]
        return result, review_needed

    except Exception as exc:
        logger.warning("Ollama classify failed: %s", exc)
        return {}, list(unknown_cols)


def chat(
    user_message: str,
    context: Optional[Dict[str, Any]] = None,
    history: Optional[List[Dict[str, str]]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Free-form chat about a dataset analysis.

    Args:
        user_message — the user's question or correction request
        context      — Phase 1 / Phase 2 scan result dict (injected as system context)
        history      — prior turn messages [{"role": "user"|"assistant", "content": "..."}]
        model        — optional model override (defaults to OLLAMA_MODEL)

    Returns:
        {"response": str, "updates": list|None}
        updates is non-None only when the LLM suggests a classification change.
    """
    system_parts = [_CHAT_SYSTEM]
    if context:
        system_parts.append(
            "\n\nCURRENT DATASET ANALYSIS:\n" + json.dumps(context, indent=2)
        )

    messages: List[Dict[str, str]] = [
        {"role": "system", "content": "\n".join(system_parts)}
    ]
    if history:
        messages.extend(history)
    messages.append({"role": "user", "content": user_message})

    try:
        raw = _post_chat(messages, model=model, timeout=OLLAMA_TIMEOUT)
    except Exception as exc:
        logger.error("Ollama chat failed: %s", exc)
        return {
            "response": "The analysis model is currently unavailable. Please try again.",
            "updates": None,
        }

    def _extract_block(text: str, tag: str):
        open_tag  = f"<{tag}>"
        close_tag = f"</{tag}>"
        if open_tag not in text or close_tag not in text:
            return None, text
        start   = text.index(open_tag)
        end     = text.index(close_tag) + len(close_tag)
        content = text[text.index(open_tag) + len(open_tag) : text.index(close_tag)].strip()
        cleaned = (text[:start] + text[end:]).strip()
        return content, cleaned

    updates_raw, response_text = _extract_block(raw, "updates")
    followups_raw, response_text = _extract_block(response_text, "followups")

    updates = None
    if updates_raw:
        try:
            updates = json.loads(updates_raw)
            if isinstance(updates, dict):
                updates = [updates]
        except (json.JSONDecodeError, ValueError):
            updates = None

    followups = None
    if followups_raw:
        try:
            followups = json.loads(followups_raw)
            if not isinstance(followups, list):
                followups = None
        except (json.JSONDecodeError, ValueError):
            followups = None

    return {"response": response_text, "updates": updates, "followups": followups}
