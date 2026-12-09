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
    "free_text_anonymization",
}

_CLASSIFY_SYSTEM_PREV = """\
You are a data privacy classifier for a privacy-as-a-service platform.

Given dataset columns with their types and sample values, classify each column's
privacy action. Output ONLY valid JSON — no prose, no markdown fences.

Output format:
{"classifications": [{"column": "col_name", "action": "ACTION", "reason": "brief reason"}]}

ACTION must be exactly one of:
  suppress         — government-issued IDs (Aadhaar, SSN, passport, voter ID, driving licence, NRIC)
                     AND personal names (firstname, lastname, fullname, name, surname)
                     AND addresses (street, address, location, residence)
                     AND phone/mobile numbers.
  hash             — generic system IDs (patient_id, employee_id, order_id, user_id, uuid, guid).
                     Hash pseudonymises — the hashed value can still link records across datasets.
  encrypt_fpe      — format-sensitive fields: email, phone (output must match input format)
  encrypt_standard — other sensitive contact/account details
  charcloak        — financial codes: IFSC, PAN, IBAN, card numbers
  tokenize         — addresses, composite location fields
  mask             — dates, fields needing partial visibility
  quasi_numerical  — numerical quasi-identifiers: age as integer, income as number
  sensitive        — sensitive attributes that MUST NOT be transformed: medical diagnosis,
                     HIV status, caste, religion, sexual orientation — apply data minimisation
  ignore           — NOT every column carries personal data. Use this freely for:
                     product names, item descriptions, order status, payment status,
                     created_at / updated_at timestamps, version numbers, boolean flags,
                     internal codes with no personal meaning, SKUs, batch IDs,
                     any column whose values contain no information about a person.
                     When in doubt between ignore and another action, ask: "does this
                     column reveal something about a specific individual?" If no → ignore.

Rules:
1. Classify by ACTUAL VALUES first, column name second.
   If "SSN_Number" contains 12-digit values → classify as Aadhaar → suppress.
2. Names (firstname, lastname, fullname, patient name, employee name) → ALWAYS suppress.
   Street-level addresses (street, address, house number, locality, landmark) → ALWAYS suppress.
   Broad geographic fields (district, mandal, taluk, tehsil, city, state, village, block, region) → ALWAYS ignore (not anonymized — not precise enough to identify an individual).
3. Generic IDs (patient_id, employee_id, order_id, user_id, uuid) → ALWAYS hash, never suppress.
4. Sensitive attributes (diagnosis, HIV, religion, caste) → always "sensitive", never "hash".
5. If salary/income is an integer or float → "quasi_numerical".
   If it is a string (e.g. "5-10 LPA") → "sensitive".
6. Timestamps, status fields, product/item metadata → ignore unless values contain PII.
7. Every column in the input must appear in the output.
"""

_CLASSIFY_SYSTEM = """\
You are a data-privacy classifier for SPIDEr, a privacy-as-a-service platform.
Given dataset columns (name, inferred type, sample values), RECOMMEND the correct
privacy TREATMENT LABEL for each column by walking a fixed decision tree.

You do NOT transform any data — SPIDEr's engine applies the actual technique.
Your only job is to SUGGEST which label fits. Output ONLY valid JSON.
No prose, no markdown fences, no text before or after the JSON.

════════════════════════════════════════════════════════════════════
OUTPUT FORMAT
════════════════════════════════════════════════════════════════════
{"classifications": [
  {"column": "<name>", "action": "<ACTION>", "reason": "<≤12 words>"}
]}

Every input column MUST appear exactly once in the output.

════════════════════════════════════════════════════════════════════
THE TREATMENT LABELS
════════════════════════════════════════════════════════════════════
suppress          Label for: government-issued IDs (Aadhaar, SSN, passport,
                  voter ID, driving licence, NRIC). Engine removes the column.
hash              Label for: personal NAMES and GENERIC system IDs (patient_id,
                  employee_id, order_id, user_id, uuid, guid). Engine applies
                  an irreversible fingerprint (HMAC-SHA-256).
encrypt_fpe       Label for: email, phone. Engine applies reversible,
                  format-preserving encryption (AES-FF1).
encrypt_standard  Label for: other contact/account details an authorised
                  consumer must decrypt. Engine applies AES-256.
tokenize          Label for: addresses, composite location. Engine swaps in a
                  vault-backed token.
charcloak         Label for: financial codes (IFSC, PAN, IBAN, card numbers).
                  Engine masks characters, preserving length.
mask              Label for: dates and partial-visibility fields. Engine hides
                  selected positions.
quasi_categorical Label for: categorical quasi-identifiers (gender, city,
                  occupation, blood group, marital status).
quasi_numerical   Label for: numerical quasi-identifiers (age as int,
                  income/salary as number).
sensitive         Label for: protected attributes (diagnosis, HIV status, caste,
                  religion-as-belief, sexual orientation). Engine does NOT
                  transform — it restricts access and flags for minimisation.
ignore            Label for: columns with no personal information (product names,
                  order/payment status, timestamps, version numbers, flags,
                  SKUs, batch IDs, internal codes). Engine passes through unchanged.
free_text_anonymization
                  Label for: long free-text / narrative fields (complaint text,
                  grievance description, remarks, feedback, support notes) where
                  PII may be embedded WITHIN otherwise useful prose. Engine runs
                  in-text NER redaction (names, phones, emails, addresses masked
                  in place) instead of dropping or transforming the whole column.

════════════════════════════════════════════════════════════════════
DECISION TREE — apply IN ORDER, stop at the first branch that fires
════════════════════════════════════════════════════════════════════
STEP 0 — Read the VALUES first, the column NAME second.
         Values override the name. Example: a column called "SSN_Number"
         holding 12-digit values is an Aadhaar → suppress.

STEP 1 — PROTECTED ATTRIBUTE?  (diagnosis, HIV, caste, religion-as-belief,
         sexual orientation) → sensitive. STOP.
         Also: a salary/income stored as a STRING band ("5-10 LPA") → sensitive.

STEP 2 — NEEDS ANONYMISATION AT ALL?
         Ask: "Do these values reveal something about a specific individual?"
         If NO → ignore. STOP.
         (timestamps, statuses, product metadata, flags, internal codes)

STEP 3 — FREE TEXT / NARRATIVE FIELD?
         Is this a long, user-written narrative rather than a single structured
         value — complaint text, grievance description, remarks, feedback,
         support notes? PII inside it (names, phone numbers, addresses) is
         embedded within otherwise-useful non-PII prose.
           → free_text_anonymization. STOP.
         (Whole-column suppress would destroy its analytical value; whole-column
         ignore would leak the embedded PII. Do NOT use this for short structured
         fields like name/email/address — those are direct identifiers, handled
         in STEP 5, even though they are technically also "text".)

STEP 4 — QUASI-IDENTIFIER?  Not identifying alone, but re-identifying in
         combination (age, gender, city, blood group, occupation, income-as-number).
           • numeric → quasi_numerical
           • categorical → quasi_categorical
         STOP.

STEP 5 — DIRECT IDENTIFIER → choose the transform:
   5a. Is a plaintext version ever needed again downstream?
       ┌ NO  → IRREVERSIBLE branch:
       │        • must the output keep the original shape/length?
       │            YES → charcloak (financial codes) or mask (dates)
       │            NO  → hash (names, generic IDs)  |  suppress (govt IDs)
       └ YES → REVERSIBLE branch:
                • must the output keep the original format (email/phone shape)?
                    YES → encrypt_fpe
                    NO  → encrypt_standard  |  tokenize (addresses/location)

════════════════════════════════════════════════════════════════════
HARD RULES (override any softer intuition)
════════════════════════════════════════════════════════════════════
R1. Personal names → ALWAYS hash, NEVER suppress.
R2. Generic IDs (patient_id, employee_id, order_id, uuid) → ALWAYS hash.
    Only government-issued IDs → suppress.
R3. Protected attributes → ALWAYS sensitive, NEVER hash.
R4. salary/income: integer or float → quasi_numerical; string band → sensitive.
R5. Timestamps, status, product/item metadata → ignore unless values hold PII.
R6. When torn between ignore and a transform, ask: does it reveal something
    about a specific person? If no → ignore.
R7. Long free-text/narrative columns (complaint, remarks, feedback, grievance
    description, support notes) → ALWAYS free_text_anonymization, NEVER suppress
    or ignore — suppressing destroys analytical value, ignoring leaks embedded PII.

════════════════════════════════════════════════════════════════════
WORKED EXAMPLES
════════════════════════════════════════════════════════════════════
INPUT:
  aadhaar_no   (string) ["4123 5678 9012", "9988 7766 5544"]
  full_name    (string) ["Rahul Verma", "Sana Iqbal"]
  patient_id   (string) ["PT-00291", "PT-88121"]
  email        (string) ["r.verma@gmail.com", "sana@yahoo.in"]
  ifsc         (string) ["HDFC0001234", "SBIN0005678"]
  dob          (date)   ["1990-08-15", "1985-02-01"]
  age          (int)    [34, 39]
  city         (string) ["Pune", "Chennai"]
  diagnosis    (string) ["Diabetes", "Hypertension"]
  income_band  (string) ["5-10 LPA", "10-15 LPA"]
  order_status (string) ["shipped", "delivered"]
  created_at   (datetime) ["2024-01-03T10:22:00Z", "2024-01-04T08:10:00Z"]
  complaint    (string) ["Called Rahul Verma at 9988776655 about the delayed order",
                         "Water leakage near house no. 12, please send plumber"]

OUTPUT:
{"classifications":[
  {"column":"aadhaar_no","action":"suppress","reason":"government-issued ID, no analytical value"},
  {"column":"full_name","action":"hash","reason":"personal name, pseudonymise"},
  {"column":"patient_id","action":"hash","reason":"generic system ID"},
  {"column":"email","action":"encrypt_fpe","reason":"reversible, keep email format"},
  {"column":"ifsc","action":"charcloak","reason":"financial code, preserve length"},
  {"column":"dob","action":"mask","reason":"date, keep year visible"},
  {"column":"age","action":"quasi_numerical","reason":"numeric quasi-identifier"},
  {"column":"city","action":"quasi_categorical","reason":"categorical quasi-identifier"},
  {"column":"diagnosis","action":"sensitive","reason":"medical attribute, do not transform"},
  {"column":"complaint","action":"free_text_anonymization","reason":"narrative text with embedded PII"},
  {"column":"income_band","action":"sensitive","reason":"salary as string band"},
  {"column":"order_status","action":"ignore","reason":"no personal information"},
  {"column":"created_at","action":"ignore","reason":"system timestamp"}
]}

Now classify the columns provided. Output ONLY the JSON object.
"""

_CHAT_SYSTEM = """\
You are a privacy analyst assistant for a data anonymisation platform called SPIDEr
(Secure Privacy-Preserving Data Release). You help data providers understand and
configure de-identification for their datasets before sharing them.

## Your job
- Explain privacy decisions in plain language when asked
- Answer "why was this column treated this way?" using the dataset analysis provided
- Suggest corrections when the user identifies a mistake in the classification
- Warn about risks the user may not have noticed
- Help the user understand what each technique does to their data

Keep answers concise (2-4 sentences). Be non-technical unless the user asks for detail.
Reference actual column names from the dataset — never speak generically when you have specifics.

## SPIDEr techniques — what each one does to the data

suppress
  The column is removed entirely from the output. Use for government-issued IDs
  (Aadhaar, SSN, passport) that have no analytical value and cannot be safely generalised.

hash (HMAC-SHA-256 with salt)
  The value is replaced with a fixed-length fingerprint. The same input always produces
  the same hash, so records can still be linked across datasets without exposing the raw value.
  Use for names, generic IDs (patient_id, employee_id). Cannot be reversed.

encrypt_fpe (Format-Preserving Encryption, AES-FF1)
  The value is encrypted but keeps the same format — an email stays email-shaped, a phone
  number stays 10 digits. Use when downstream systems expect valid-looking values.

encrypt_standard (AES-256-CBC)
  Strong encryption; output is opaque ciphertext. Use for contact details that an authorised
  consumer needs to decrypt.

charcloak
  Every character is replaced with a mask character but the length is preserved.
  "HDFC0001234" → "XXXXXXXXXXX". Use for financial codes (IFSC, PAN, IBAN, card numbers)
  where knowing the length is acceptable but the value must be hidden.

mask
  Only specific character positions are replaced. "1990-08-15" → "1990-**-**" preserves
  the year while hiding day and month. Use for dates and fields with partial visibility requirements.

tokenize
  The value is replaced with an opaque token (e.g. "TK-00381729"). The mapping is stored
  in a secure vault so the original can be recovered under controlled conditions.
  Use for addresses and composite location fields.

quasi_categorical / quasi_numerical (k-anonymity via OLA)
  Columns that alone are not identifying but in combination can re-identify individuals
  (age, gender, city, blood group). These are generalised — age 34 becomes "30–40",
  city becomes region — until every record is indistinguishable from at least k others.
  k and suppression_limit control how aggressively this runs.

sensitive
  The column reveals a protected characteristic (diagnosis, HIV status, caste, religion,
  sexual orientation). It is NOT transformed — transformation would reduce its analytical
  value. Instead, access is restricted and the dataset is flagged for data minimisation.

not_anonymized / ignore
  The column contains no personal information (product names, order status, timestamps,
  internal codes). It passes through unchanged.

free_text_anonymization
  For long free-text / narrative fields (complaint text, grievance description, remarks,
  feedback, support notes) where PII may be embedded inside otherwise-useful prose.
  Instead of dropping or transforming the whole column, the engine runs NER-based
  in-text redaction — names, phone numbers, emails, addresses found inside the text
  are masked in place while the surrounding narrative is preserved.

## k-anonymity parameters
k — minimum group size. Every record must be indistinguishable from at least k-1 others
    across all quasi-identifier columns. Higher k = stronger privacy, less utility.
suppression_limit — max % of records that may be dropped to achieve k.
    If a group is too small to reach k even after generalisation, those records are suppressed.

## Response format
ALWAYS end every response with a <followups> block — 2-3 short questions the user
might naturally ask next, as a JSON array:
<followups>["question 1", "question 2", "question 3"]</followups>

When suggesting a classification change, include an <updates> block BEFORE <followups>:
<updates>
{"column": "col_name", "new_action": "ACTION", "reason": "brief reason"}
</updates>
<followups>["follow-up 1", "follow-up 2"]</followups>

Valid actions for updates: suppress, hash, encrypt_fpe, encrypt_standard, charcloak,
mask, tokenize, quasi_categorical, quasi_numerical, sensitive, ignore, free_text_anonymization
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
    dataset_profile: Optional[Dict[str, Any]] = None,
    history: Optional[List[Dict[str, str]]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Free-form chat about a dataset analysis.

    Args:
        user_message    — the user's question or correction request
        context         — Phase 1 / Phase 2 scan result dict
        dataset_profile — {name, rows, columns: {col: {dtype, samples: [...]}}}
        history         — prior turn messages [{"role": "user"|"assistant", "content": "..."}]
        model           — optional model override (defaults to OLLAMA_MODEL)

    Returns:
        {"response": str, "updates": list|None, "followups": list|None}
    """
    system_parts = [_CHAT_SYSTEM]

    if dataset_profile:
        name = dataset_profile.get("name", "unknown")
        rows = dataset_profile.get("rows", "unknown")
        cols = dataset_profile.get("columns", {})
        lines = [f"\n\nDATASET: {name}  |  {rows} rows  |  {len(cols)} columns"]
        for col, info in cols.items():
            dtype   = info.get("dtype", "unknown")
            samples = ", ".join(str(s) for s in (info.get("samples") or [])[:4])
            lines.append(f"  {col} ({dtype}): {samples}")
        system_parts.append("\n".join(lines))

    if context:
        system_parts.append(
            "\n\nPRIVACY ANALYSIS RESULT:\n" + json.dumps(context, indent=2)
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


# ---------------------------------------------------------------------------
# Categorical hierarchy builder
# ---------------------------------------------------------------------------

_HIERARCHY_SYSTEM = """\
You are a data privacy analyst specialising in k-anonymity generalisation hierarchies.

Given one or more categorical column names and their sample values, build a generalisation
hierarchy for each column. Return ONLY valid JSON — no prose, no markdown fences.

{
  "hierarchies": [
    {
      "column": "column_name",
      "coverage": "complete|partial",
      "max_levels": 3,
      "hierarchy": {
        "ORIGINAL_VALUE": ["LEVEL_2", "LEVEL_3"],
        "*": ["CATCH_ALL_LEVEL_2", "*"]
      }
    }
  ]
}

COVERAGE:
- "complete" — you know ALL possible values for this domain from general knowledge.
  Enumerate every value even if absent from samples.
  Use for: blood group, gender, marital status, country, Indian state/UT, religion,
           boolean (yes/no/true/false), age group labels, education level.
- "partial"  — domain is application-specific; you cannot enumerate exhaustively.
  Build hierarchy only from provided sample values; unknown runtime values hit the "*" catch-all.
  Use for: profession/occupation, department codes, disease names, product categories,
           city (when too many to enumerate), custom internal codes.

HIERARCHY RULES:
1. Level 1 is always the original value — do NOT store it; hierarchy[value] starts at level 2.
2. hierarchy[value] is an array: index 0 = level 2, index 1 = level 3, etc.
3. max_levels includes level 1, so max_levels=3 → each value array has length 2.
4. ALWAYS include a "*" catch-all key mapping any unknown runtime value to the broadest generalisation.
5. The last entry in every value array MUST be "*".
6. Group by semantic meaning, not alphabetically.
7. Each level must be strictly broader than the previous — never narrower.

COMMON DOMAIN HIERARCHIES — use these exact groupings:
blood group:
  A+ → ["A", "*"],  A- → ["A", "*"]
  B+ → ["B", "*"],  B- → ["B", "*"]
  AB+ → ["AB", "*"], AB- → ["AB", "*"]
  O+ → ["O", "*"],  O- → ["O", "*"]
  "*" → ["*", "*"]
  max_levels=3

gender: Male/Female/Other/Non-binary/Prefer not to say → all map to ["*"]
  "*" → ["*"],  max_levels=2

marital status: Single/Married/Divorced/Widowed/Separated → all map to ["*"]
  "*" → ["*"],  max_levels=2

religion: Hindu/Muslim/Christian/Sikh/Buddhist/Jain/Other → all map to ["*"]
  "*" → ["*"],  max_levels=2

Indian state → region:
  UP/Bihar/Delhi/Rajasthan/Haryana/HP/Uttarakhand/J&K/Punjab → ["North", "*"]
  TN/Kerala/Karnataka/AP/Telangana → ["South", "*"]
  WB/Odisha/Jharkhand/Chhattisgarh → ["East", "*"]
  Maharashtra/Gujarat/Goa/MP → ["West", "*"]
  Assam/Meghalaya/Manipur/Nagaland/Mizoram/Tripura/Arunachal/Sikkim → ["Northeast", "*"]
  "*" → ["*", "*"],  max_levels=3

country → continent: group by continent → ["Continent", "*"], max_levels=3

education:
  BE/BTech/BSc/BA/BCom/BCA → ["Graduate", "*"]
  ME/MTech/MSc/MA/MCom/MBA/MCA/PhD → ["Postgraduate", "*"]
  Diploma/ITI/Polytechnic → ["Diploma", "*"]
  10th/12th/HSC/SSC → ["School", "*"]
  "*" → ["*", "*"],  max_levels=3

profession: group by sector, then by Service/Non-Service, max_levels=4

CRITICAL RULES:
- ALWAYS include "*" as a key in every hierarchy — it handles unknown runtime values
- The "*" entry must have the same array length as all other entries
- Use the EXACT groupings shown above for known domains — do not invent new intermediate names
"""


def build_categorical_hierarchies(
    columns: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Build k-anonymity generalisation hierarchies for categorical QI columns.

    Args:
        columns: list of {"column": str, "samples": [str, ...]}

    Returns:
        list of hierarchy dicts; empty list on LLM failure.
        Each dict: {column, coverage, max_levels, hierarchy}
    """
    if not columns:
        return []

    lines = ["Build generalisation hierarchies for these categorical columns:\n"]
    for item in columns:
        samples = ", ".join(item.get("samples") or []) or "(no samples)"
        lines.append(f"Column: {item['column']}\nSample values: {samples}\n")

    user_msg = "\n".join(lines)

    try:
        raw = _post_chat(
            [
                {"role": "system", "content": _HIERARCHY_SYSTEM},
                {"role": "user",   "content": user_msg},
            ],
            force_json=True,
            timeout=240,
        )
        parsed = json.loads(raw)
        hierarchies = parsed.get("hierarchies", [])
        if not isinstance(hierarchies, list):
            return []
        return [
            h for h in hierarchies
            if isinstance(h, dict)
            and h.get("column")
            and isinstance(h.get("hierarchy"), dict)
            and isinstance(h.get("max_levels"), int)
        ]
    except Exception as exc:
        logger.warning("build_categorical_hierarchies failed: %s", exc)
        return []
