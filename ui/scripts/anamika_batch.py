#!/usr/bin/env python3
"""
Batch-anonymise a folder of CSVs through Anamika, exactly as the browser does.

Every request shape, constant, config transform and crypto step below is a port
of the UI source in this repo. Each section names the file it mirrors; when the
two disagree, the TypeScript is right and this file has a bug.

    ANAMIKA_TOKEN=<sso access token> python3 scripts/anamika_batch.py [--dry-run] [--force]

See scripts/README.md.
"""

from __future__ import annotations

import argparse
import base64
import csv
import decimal
import getpass
import hashlib
import io
import json
import math
import os
import re
import shlex
import struct
import subprocess
import sys
import time
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import jwt as pyjwt
import requests
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives import hmac as c_hmac
from cryptography.hazmat.primitives import padding as sym_padding
from cryptography.hazmat.primitives.asymmetric import padding as asym_padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import load_der_public_key

# --------------------------------------------------------------------------- #
# Constants — src/environments/environments.ts, src/types/directUploadTypes.ts
# --------------------------------------------------------------------------- #

MIDDLEWARE_URL = "https://buffer-middleware.iudx.org.in"  # tee_url.url
MAA_ISSUER = "https://sharedeus2.eus2.attest.azure.net"  # issuer.url

MB = 1024 * 1024

# direct_upload
CHUNK_SIZE = 64 * MB
MAX_CHUNKS = 16
RETRIES = 3
CHUNK_TIMEOUT_S = 300  # chunkTimeoutMs 300_000
PREVIEW_BYTES = 1 * MB
MAX_CSV_BYTES = 300 * MB  # maxBytesByFormat.csv

# privacy_scan
SCAN_MAX_BYTES = 2 * MB
SCAN_MAX_ROWS = 10
SCAN_PROBE_BYTES = 256 * 1024

# LocalDataSelector.tsx PREVIEW_ROWS_COUNT
PREVIEW_ROWS_COUNT = 10

ENCLAVE_UPLOAD_SCHEME = "enclave://upload/"
ENCLAVE_DOWNLOAD_SENTINEL = "enclave://download"
ENCLAVE_NO_KEYVAULT = "enclave://none"

# utils/authRefresh.ts RENEW_LEAD_MS — the UI renews this far ahead of expiry.
TOKEN_LEAD_S = 60

TERMINAL_JOB_STATES = ("COMPLETED", "FAILED", "CANCELLED")
POLL_INTERVAL_S = 5

OUTPUT_MAGIC = b"SPIDROU1"
OUTPUT_MAX_HEADER_BYTES = 1 << 20


class SkipFile(Exception):
    """This file cannot or should not go further. The batch continues."""


class AbortBatch(Exception):
    """Stop the whole batch (e.g. the user declined to supply a token)."""


# --------------------------------------------------------------------------- #
# JavaScript semantics
#
# The config is produced by JS code operating on JS values, then serialised
# with JSON.stringify. Reproducing it byte-for-byte needs JS's Number(),
# Number#toString, truthiness and property-key ordering, not Python's.
# --------------------------------------------------------------------------- #


class _Undefined:
    def __repr__(self) -> str:
        return "undefined"


UNDEFINED: Any = _Undefined()
"""JS `undefined`. final-form deletes a key set to it."""


class _Hole:
    def __repr__(self) -> str:
        return "<hole>"


HOLE: Any = _Hole()
"""A sparse-array hole. JSON.stringify writes it as null."""

# StrWhiteSpaceChar in the ECMAScript spec: WhiteSpace + LineTerminator.
_JS_WS = "\t\n\v\f\r                  　﻿"
_JS_DECIMAL = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")


def js_trim(s: str) -> str:
    return s.strip(_JS_WS)


def is_js_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def js_number(s: str) -> float:
    """`Number(string)`. NaN is returned as math.nan."""
    t = js_trim(s)
    if t == "":
        return 0.0
    for prefix, base in (("0x", 16), ("0o", 8), ("0b", 2)):
        if t[:2].lower() == prefix:
            digits = t[2:]
            valid = {16: "0123456789abcdefABCDEF", 8: "01234567", 2: "01"}[base]
            if digits and all(c in valid for c in digits):
                try:
                    return float(int(digits, base))
                except OverflowError:
                    return math.inf
            return math.nan
    if t in ("Infinity", "+Infinity"):
        return math.inf
    if t == "-Infinity":
        return -math.inf
    if _JS_DECIMAL.fullmatch(t):
        return float(t)
    return math.nan


def js_to_number(v: Any) -> float:
    """`Number(value)` for the value types that occur in a form."""
    if v is None:
        return 0.0
    if v is UNDEFINED:
        return math.nan
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if is_js_number(v):
        return float(v)
    if isinstance(v, str):
        return js_number(v)
    return math.nan


def js_number_to_string(x: float) -> str:
    """`Number.prototype.toString()` — ECMAScript Number::toString, radix 10."""
    x = float(x)
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Infinity" if x > 0 else "-Infinity"
    if x == 0:
        return "0"
    sign = "-" if x < 0 else ""
    # repr() is the shortest round-tripping decimal, as JS uses.
    tup = decimal.Decimal(repr(abs(x))).as_tuple()
    raw = "".join(map(str, tup.digits))
    n = len(raw) + tup.exponent
    digits = raw.rstrip("0")
    lead = len(raw) - len(raw.lstrip("0"))
    digits = digits[lead:] if lead else digits
    n -= lead
    k = len(digits)
    if k <= n <= 21:
        out = digits + "0" * (n - k)
    elif 0 < n <= 21:
        out = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        out = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        exp = ("+" if e >= 0 else "-") + str(abs(e))
        out = digits[0] + ("." + digits[1:] if k > 1 else "") + "e" + exp
    return sign + out


def js_prop_key(v: Any) -> str:
    """The property key JS derives from `obj[v]`."""
    if isinstance(v, str):
        return v
    if isinstance(v, bool):
        return "true" if v else "false"
    if is_js_number(v):
        return js_number_to_string(v)
    if v is None:
        return "null"
    if v is UNDEFINED:
        return "undefined"
    if isinstance(v, list):
        return ",".join("" if (x is None or x is UNDEFINED or x is HOLE) else js_prop_key(x) for x in v)
    return "[object Object]"


def js_truthy(v: Any) -> bool:
    if v is None or v is UNDEFINED or v is HOLE:
        return False
    if isinstance(v, bool):
        return v
    if is_js_number(v):
        return not (v == 0 or (isinstance(v, float) and math.isnan(v)))
    if isinstance(v, str):
        return v != ""
    return True  # objects and arrays, including empty ones


def _is_array_index(k: str) -> bool:
    return k.isdigit() and k.isascii() and str(int(k)) == k and int(k) < 2**32 - 1


def js_keys(d: dict) -> list:
    """Own-key order of a JS object: array indices ascending, then insertion order."""
    idx = sorted((k for k in d if isinstance(k, str) and _is_array_index(k)), key=int)
    return idx + [k for k in d if not (isinstance(k, str) and _is_array_index(k))]


def js_get(obj: Any, key: Any, default: Any = UNDEFINED) -> Any:
    """`obj?.[key]`."""
    if isinstance(obj, dict):
        return obj.get(js_prop_key(key), default)
    if isinstance(obj, list):
        k = js_prop_key(key)
        if _is_array_index(k) and int(k) < len(obj):
            v = obj[int(k)]
            return default if v is HOLE else v
        if k == "length":
            return len(obj)
    return default


def js_stringify(value: Any, indent: int | None = None) -> str:
    """`JSON.stringify(value, null, indent)`."""

    def ser(v: Any, level: int) -> str | None:
        if v is UNDEFINED:
            return None
        if v is None or v is HOLE:
            return "null"
        if isinstance(v, bool):
            return "true" if v else "false"
        if is_js_number(v):
            return js_number_to_string(v) if math.isfinite(float(v)) else "null"
        if isinstance(v, str):
            return json.dumps(v, ensure_ascii=False)
        pad_in = "\n" + " " * (indent * (level + 1)) if indent else ""
        pad_out = "\n" + " " * (indent * level) if indent else ""
        if isinstance(v, list):
            if not v:
                return "[]"
            items = [ser(x, level + 1) or "null" for x in v]
            return "[" + pad_in + ("," + pad_in).join(items) + pad_out + "]"
        if isinstance(v, dict):
            colon = ": " if indent else ":"
            parts = []
            for k in js_keys(v):
                s = ser(v[k], level + 1)
                if s is not None:
                    parts.append(json.dumps(k, ensure_ascii=False) + colon + s)
            if not parts:
                return "{}"
            return "{" + pad_in + ("," + pad_in).join(parts) + pad_out + "}"
        raise TypeError(f"cannot serialise {type(v).__name__}")

    out = ser(value, 0)
    return "" if out is None else out


# --------------------------------------------------------------------------- #
# final-form's `form.change(name, value)` — setIn from final-form/src/structure
#
# The UI's config IS the final-form values object, so the write semantics
# matter: paths split on "." and "[]", numeric segments build arrays, and
# setting undefined deletes the key (collapsing an emptied parent).
# --------------------------------------------------------------------------- #

_FF_KEYS = re.compile(r"[.\[\]]+")


def ff_to_path(name: str) -> list[str]:
    if not name:
        return []
    return [p for p in _FF_KEYS.split(name) if p]


def _ff_is_nan(key: str | None) -> bool:
    if key is None:
        return True  # isNaN(undefined)
    return math.isnan(js_number(key))


def _ff_set(current: Any, index: int, path: list[str], value: Any) -> Any:
    if index >= len(path):
        return value
    key = path[index]

    if _ff_is_nan(key):  # object set
        if current is UNDEFINED or current is None or current is HOLE:
            result = _ff_set(UNDEFINED, index + 1, path, value)
            return UNDEFINED if result is UNDEFINED else {key: result}
        if isinstance(current, list):
            raise ValueError("Cannot set a non-numeric property on an array")
        if not isinstance(current, dict):
            raise ValueError(f"Cannot set property {key!r} on a primitive value")
        existing = current.get(key, UNDEFINED)
        result = _ff_set(existing, index + 1, path, value)
        if result is UNDEFINED:
            num_keys = len(current)
            if existing is UNDEFINED and num_keys == 0:
                return UNDEFINED
            if existing is not UNDEFINED and num_keys <= 1:
                prev = path[index - 1] if index > 0 else None
                if not _ff_is_nan(prev):
                    return {}
                return UNDEFINED
            return {k: v for k, v in current.items() if k != key}
        out = dict(current)
        out[key] = result
        return out

    # array set
    num_key = int(js_number(key))
    if current is UNDEFINED or current is None or current is HOLE:
        result = _ff_set(UNDEFINED, index + 1, path, value)
        if result is UNDEFINED:
            return UNDEFINED
        return [HOLE] * num_key + [result]
    if not isinstance(current, list):
        raise ValueError("Cannot set a numeric property on an object")
    existing = current[num_key] if num_key < len(current) else UNDEFINED
    result = _ff_set(UNDEFINED if existing is HOLE else existing, index + 1, path, value)
    arr = list(current)
    if num_key >= len(arr):
        arr.extend([HOLE] * (num_key - len(arr) + 1))
    arr[num_key] = result
    return arr


class Form:
    """A final-form values object."""

    def __init__(self) -> None:
        self.values: dict = {}

    def change(self, name: str, value: Any) -> None:
        out = _ff_set(self.values, 0, ff_to_path(name), value)
        self.values = {} if out is UNDEFINED else out

    def get(self, *keys: Any) -> Any:
        cur: Any = self.values
        for k in keys:
            cur = js_get(cur, k)
            if cur is UNDEFINED:
                return UNDEFINED
        return cur


# --------------------------------------------------------------------------- #
# CSV head preview — utils/headPreview.ts previewCsvHead + papaparse 5.5
# --------------------------------------------------------------------------- #

_PAPA_DELIMITERS = [",", "\t", "|", ";", "\x1e", "\x1f"]
csv.field_size_limit(sys.maxsize)  # papaparse has no field-size cap; free-text fields can be long


def read_head_text(data: bytes, nbytes: int) -> str:
    """`readHeadText`: TextDecoder("utf-8", {fatal: false}) strips a leading BOM."""
    return data[: min(nbytes, len(data))].decode("utf-8-sig", errors="replace")


def _papa_rows(text: str, delimiter: str) -> list[list[str]]:
    return list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, quotechar='"', doublequote=True, strict=False))


def _papa_empty(row: list[str]) -> bool:
    return len(row) == 1 and row[0] == ""


def papa_guess_delimiter(text: str) -> str:
    """papaparse guessDelimiter(), skipEmptyLines: true, preview 10."""
    best_delim, best_delta, max_field_count = None, None, None
    for delim in _PAPA_DELIMITERS:
        delta, avg, empty = 0, 0.0, 0
        prev = None
        preview = _papa_rows(text, delim)[:10]
        for row in preview:
            if _papa_empty(row):
                empty += 1
                continue
            count = len(row)
            avg += count
            if prev is None:
                prev = count
                continue
            if count > 0:
                delta += abs(count - prev)
                prev = count
        if preview and len(preview) - empty > 0:
            avg /= len(preview) - empty
        if (best_delta is None or delta <= best_delta) and (max_field_count is None or avg > max_field_count) and avg > 1.99:
            best_delta, best_delim, max_field_count = delta, delim, avg
    return best_delim or ","


def papa_dedupe_header(header: list[str]) -> list[str]:
    """papaparse 5.4+ renames duplicate header names to name_1, name_2, ..."""
    out = list(header)
    counts: dict[str, int] = {}
    used = set(header)
    for i, name in enumerate(header):
        if name not in counts:
            counts[name] = 1
            out[i] = name
            continue
        suffix = counts[name]
        while True:
            candidate = f"{name}_{suffix}"
            suffix += 1
            if candidate not in used:
                break
        used.add(candidate)
        out[i] = candidate
        counts[name] += 1
    return out


@dataclass
class HeadPreview:
    rows: list[dict]
    columns: list[str]


def preview_csv_head(data: bytes, head_bytes: int, max_rows: int) -> HeadPreview:
    """`previewCsvHead(file, headBytes, maxRows)` with Papa {header, skipEmptyLines, preview}."""
    text = read_head_text(data, head_bytes)
    truncated = len(data) > head_bytes
    last_nl = text.rfind("\n")
    safe = text[:last_nl] if truncated and last_nl > 0 else text

    delim = papa_guess_delimiter(safe)
    # With header: true papaparse bumps preview by one to account for the header.
    raw = _papa_rows(safe, delim)[: max_rows + 1]
    raw = [r for r in raw if not _papa_empty(r)]
    if not raw:
        return HeadPreview([], [])
    fields = papa_dedupe_header(raw[0])
    rows: list[dict] = []
    for r in raw[1:]:
        obj: dict = {}
        for j, value in enumerate(r):
            if j >= len(fields):
                obj.setdefault("__parsed_extra", []).append(value)
            else:
                obj[fields[j]] = value
        rows.append(obj)
    rows = [r for r in rows if r]
    return HeadPreview(rows, fields)


def detect_column_type(rows: list[dict], column: str) -> str:
    """utils/detectColumnTypes.ts detectColumnType."""
    if not rows:
        return "string"
    has_float = has_int = has_string = False
    for row in rows[: min(10, len(rows))]:
        value = row.get(column, UNDEFINED)
        if value is UNDEFINED or value is None or value == "":
            continue
        s = js_trim(",".join(value) if isinstance(value, list) else str(value))
        num = js_number(s)
        if not math.isnan(num) and s != "":
            if "." in s or not (math.isfinite(num) and num == int(num)):
                has_float = True
            else:
                has_int = True
        else:
            has_string = True
    if has_string:
        return "string"
    if has_float:
        return "float"
    if has_int:
        return "int"
    return "string"


def detect_all_column_types(rows: list[dict]) -> dict[str, str]:
    if not rows:
        return {}
    return {c: detect_column_type(rows, c) for c in js_keys(rows[0])}


# --------------------------------------------------------------------------- #
# Scan sample — utils/headPreview.ts buildCsvScanSample
# --------------------------------------------------------------------------- #


@dataclass
class ScanSample:
    body: bytes
    sampled: bool
    sampled_rows: int | None
    estimated_total_rows: int | None


def _count_data_rows(text: str) -> int:
    return max(len(text.split("\n")) - 1, 0)


def build_csv_scan_sample(data: bytes, max_bytes: int, max_rows: int, probe_bytes: int) -> ScanSample:
    size = len(data)
    probe_size = min(probe_bytes, size)
    probe_rows = _count_data_rows(read_head_text(data, probe_size))
    bytes_per_row = probe_size / probe_rows if probe_rows > 0 else 0
    bytes_for_max_rows = math.ceil(bytes_per_row * (max_rows + 1)) if bytes_per_row > 0 else max_bytes
    slice_bytes = min(max_bytes, bytes_for_max_rows)
    if slice_bytes >= size:
        return ScanSample(data, False, None, None)
    text = read_head_text(data, slice_bytes)
    last_nl = text.rfind("\n")
    safe = text[:last_nl] if last_nl > 0 else text
    return ScanSample(
        safe.encode("utf-8"),
        True,
        _count_data_rows(safe),
        round(size / bytes_per_row) if bytes_per_row > 0 else None,
    )


# --------------------------------------------------------------------------- #
# Privacy-service responses — utils/normalisePrivacyResult.ts
# --------------------------------------------------------------------------- #


def _as_str_list(v: Any) -> list[str]:
    return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []


def _as_list(v: Any) -> list:
    return list(v) if isinstance(v, list) else []


def _as_dict(v: Any) -> dict:
    return v if isinstance(v, dict) else {}


def normalise_phase1(raw: Any, session_id: str | None = None) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    out = {
        "session_id": raw.get("session_id") or session_id or "",
        "phase": 1,
        "individual_candidates": _as_list(raw.get("individual_candidates")),
        "composite_candidates": _as_list(raw.get("composite_candidates")),
        "sensitive_parameters": _as_list(raw.get("sensitive_parameters")),
        "context_insights": _as_list(raw.get("context_insights")),
        "notes": _as_str_list(raw.get("notes")),
    }
    if raw.get("dataset_context"):
        out["dataset_context"] = raw["dataset_context"]
    return out


def normalise_phase2(raw: Any, session_id: str | None = None) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    quasi = _as_dict(raw.get("quasi_identifiers"))
    out = {
        "session_id": raw.get("session_id") or session_id or "",
        "phase": 2,
        "suppress": _as_str_list(raw.get("suppress")),
        "hashing_with_salt": _as_str_list(raw.get("hashing_with_salt")),
        "encrypt": _as_list(raw.get("encrypt")),
        "masking": _as_list(raw.get("masking")),
        "tokenization": _as_list(raw.get("tokenization")),
        "charcloak": _as_str_list(raw.get("charcloak")),
        "free_text_anonymization": _as_str_list(raw.get("free_text_anonymization")),
        "key_identifier_techniques": _as_dict(raw.get("key_identifier_techniques")),
        "quasi_identifiers": {
            "categorical": _as_list(quasi.get("categorical")),
            "numerical": _as_list(quasi.get("numerical")),
        },
        "sensitive": _as_str_list(raw.get("sensitive")),
        "conflict_warnings": _as_str_list(raw.get("conflict_warnings")),
        "derivative_columns": _as_dict(raw.get("derivative_columns")),
        "review_needed": _as_str_list(raw.get("review_needed")),
        "notes": _as_str_list(raw.get("notes")),
    }
    if raw.get("categorical_hierarchies"):
        out["categorical_hierarchies"] = raw["categorical_hierarchies"]
    return out


# --------------------------------------------------------------------------- #
# Form state from dataset load — LocalDataSelector.tsx applyLoadedData,
# utils/configReset.ts resetTechniqueConfig, OptionPage.tsx
# --------------------------------------------------------------------------- #


def data_type_for(file_name: str) -> str:
    return re.sub(r"\.", "_", re.sub(r"\.(csv|xlsx?|json|dcm|png|jpe?g|bmp|tiff?|webp)$", "", file_name, flags=re.I))


def seed_form(file_name: str, columns: list[str]) -> Form:
    form = Form()
    form.change("operations", [])  # OptionPage: the k-anonymisation route
    # resetTechniqueConfig: no previous data_type, not the DP flow
    form.change("operations", [])
    form.change("join_keys", UNDEFINED)
    dt = data_type_for(file_name)
    normalized = file_name if "." in file_name else f"{file_name}.csv"
    form.change("data_type", dt)
    form.change("dataset_name", normalized)
    form.change(f"{dt}.insensitive_columns", list(columns))
    return form


# --------------------------------------------------------------------------- #
# Phase 2 -> form — KAnonymization.tsx handleApplyPhase2 + applySuggestions
# --------------------------------------------------------------------------- #


def _to_array(v: Any) -> list[str]:
    if not isinstance(v, list):
        return []
    return [s for s in (x.strip() for x in v if isinstance(x, str)) if s]


def _to_column_array(v: Any) -> list[str]:
    if not isinstance(v, list):
        return []
    out = []
    for e in v:
        if isinstance(e, str):
            out.append(e.strip())
        elif isinstance(e, dict) and isinstance(e.get("column"), str):
            out.append((e["column"] or "").strip())
        else:
            out.append("")
    return [s for s in out if s]


def _merge_unique(lists: list[list[str]]) -> list[str]:
    seen: dict[str, None] = {}
    for lst in lists:
        for x in lst:
            if js_truthy(x) and x not in seen:
                seen[x] = None
    return list(seen)


def _parse_quasi(q: Any) -> list[str]:
    if isinstance(q, list):
        return _merge_unique([_to_array(q)])
    if not isinstance(q, dict):
        return []
    return _merge_unique([_to_column_array(q.get("categorical") or []), _to_column_array(q.get("numerical") or [])])


def _parse_encrypt(enc: Any) -> tuple[list[str], list[str]]:
    if not isinstance(enc, list):
        return [], []
    cols, fpe = [], []
    for entry in enc:
        if isinstance(entry, str):
            c = entry.strip()
            if c:
                cols.append(c)
            continue
        if not isinstance(entry, dict):
            continue
        for column in js_keys(entry):
            options = entry[column]
            c = str(column or "").strip()
            if not c:
                continue
            cols.append(c)
            if isinstance(options, dict) and js_truthy(options.get("format_preserving")):
                fpe.append(c)
    return _merge_unique([cols]), _merge_unique([fpe])


def _parse_masking(masking: Any) -> tuple[list[str], dict]:
    if not isinstance(masking, list):
        return [], {}
    cols: list[str] = []
    params: dict = {}
    for entry in masking:
        if isinstance(entry, str):
            c = entry.strip()
            if c:
                cols.append(c)
            continue
        if not isinstance(entry, dict):
            continue
        raw_col = entry.get("column") or ""
        c = raw_col.strip() if isinstance(raw_col, str) else ""  # JS would throw on .trim() of a non-string
        if not c:
            continue
        cols.append(c)
        cp: dict = {}
        mc = entry.get("masking_char")
        if js_truthy(mc) and str(mc).strip():
            cp["masking_char"] = str(mc).strip()
        ctm = entry.get("characters_to_mask")
        if isinstance(ctm, list) and ctm:
            cp["characters_to_mask"] = [i for i in ctm if is_js_number(i)]
        rp = entry.get("regex_patterns")
        if isinstance(rp, list) and rp:
            cp["regex_patterns"] = rp
        if cp:
            params[c] = cp
    return _merge_unique([cols]), params


def apply_suggestions(form: Form, response: dict) -> None:
    dt = form.get("data_type")
    if not js_truthy(dt):
        return
    quasi = _merge_unique([_parse_quasi(response.get("quasi_identifiers")), _to_array(response.get("generalize"))])
    suppress = _merge_unique([_to_array(response.get("suppress")), _to_array(response.get("supress"))])
    hashing = _merge_unique([_to_array(response.get("hash")), _to_array(response.get("hashing_with_salt"))])
    enc_cols, enc_fpe = _parse_encrypt(response.get("encrypt"))
    fpe_cols = _merge_unique([enc_fpe, _to_array(response.get("format_preserving_encrypt"))])
    encrypt_cols = _merge_unique([enc_cols, fpe_cols])
    mask_cols, mask_params = _parse_masking(response.get("masking"))
    token_cols = _to_column_array(response.get("tokenization") or [])
    charcloak_cols = _to_array(response.get("charcloak") or [])
    free_cols = _to_array(response.get("free_text_anonymization") or [])

    if quasi:
        form.change(f"{dt}.quasi_identifiers", list(quasi))
        form.change(f"{dt}.generalize", list(quasi))
    if suppress:
        form.change(f"{dt}.suppress", suppress)
    if hashing:
        form.change(f"{dt}.hashing_with_salt", hashing)
    if encrypt_cols:
        form.change(f"{dt}.encrypt", encrypt_cols)
        fpe_set = set(fpe_cols)
        form.change(f"{dt}.encrypt_params", {c: {"format_preserving": c in fpe_set} for c in encrypt_cols})
    if mask_cols:
        form.change(f"{dt}.masking", mask_cols)
        for col in js_keys(mask_params):
            cp = mask_params[col]
            if js_truthy(cp.get("masking_char")):
                form.change(f"{dt}.masking_params.{col}.masking_char", cp["masking_char"])
            if cp.get("characters_to_mask"):
                form.change(f"{dt}.masking_params.{col}.characters_to_mask", cp["characters_to_mask"])
            if cp.get("regex_patterns"):
                form.change(f"{dt}.masking_params.{col}.regex_patterns", cp["regex_patterns"])
    if token_cols:
        form.change(f"{dt}.tokenization", token_cols)
    if charcloak_cols:
        form.change(f"{dt}.charcloak", charcloak_cols)
    if free_cols:
        form.change(f"{dt}.free_text_anonymization", free_cols)

    current = form.get("operations")
    ops = list(current) if isinstance(current, list) else []

    def add(op: str) -> None:
        if op not in ops:
            ops.append(op)

    if suppress:
        add("suppress")
    if hashing:
        add("hashing_with_salt")
    if encrypt_cols:
        add("encrypt")
    if mask_cols:
        add("masking")
    if token_cols:
        add("tokenization")
    if charcloak_cols:
        add("charcloak")
    if free_cols:
        add("free_text_anonymization")
    if quasi:
        add("SKALD")
    form.change("operations", ops)


def apply_phase2(form: Form, phase2: dict, phase1: dict) -> None:
    """handleApplyPhase2 with no chat overrides and no hierarchies built.

    Hierarchies start empty after /suggest (privacyAssistantSlice runSuggest
    .fulfilled) and are only built on a click, so the default path has none.
    """
    col_map: dict[str, str] = {}
    for c in phase2["suppress"]:
        col_map[c] = "suppress"
    for c in phase2["hashing_with_salt"]:
        col_map[c] = "hashing_with_salt"
    for e in phase2["encrypt"]:
        for c in js_keys(e) if isinstance(e, dict) else []:
            col_map[c] = "encrypt"
    for m in phase2["masking"]:
        col_map[js_prop_key(js_get(m, "column"))] = "masking"
    for t in phase2["tokenization"]:
        col_map[js_prop_key(js_get(t, "column"))] = "tokenization"
    for c in phase2["charcloak"]:
        col_map[c] = "charcloak"
    for c in phase2.get("free_text_anonymization") or []:
        col_map[c] = "free_text_anonymization"
    for q in phase2["quasi_identifiers"]["categorical"]:
        col_map[js_prop_key(js_get(q, "column"))] = "quasi_categorical"
    for q in phase2["quasi_identifiers"]["numerical"]:
        col_map[js_prop_key(js_get(q, "column"))] = "quasi_numerical"

    def cols(t: str) -> list[str]:
        return [c for c in js_keys(col_map) if col_map[c] == t]

    def find(lst: list, pred: Callable[[Any], bool]) -> Any:
        return next((x for x in lst if pred(x)), None)

    def masking_entry(col: str) -> dict:
        orig = find(phase2["masking"], lambda m: js_get(m, "column") == col)
        if orig is None:
            return {"column": col, "masking_char": "*"}
        out = dict(orig)
        mc = orig.get("masking_char")
        out["masking_char"] = "*" if mc is None else mc
        return out

    effective = {
        "suppress": cols("suppress"),
        "hashing_with_salt": cols("hashing_with_salt"),
        "encrypt": [
            find(phase2["encrypt"], lambda e, c=c: isinstance(e, dict) and c in js_keys(e)) or {c: {}}
            for c in cols("encrypt")
        ],
        "masking": [masking_entry(c) for c in cols("masking")],
        "tokenization": [
            find(phase2["tokenization"], lambda t, c=c: js_get(t, "column") == c) or {"column": c, "prefix": "TKN", "digits": 8}
            for c in cols("tokenization")
        ],
        "charcloak": cols("charcloak"),
        "free_text_anonymization": cols("free_text_anonymization"),
        "quasi_identifiers": {
            "categorical": [{"column": c} for c in cols("quasi_categorical")],
            "numerical": [
                find(phase2["quasi_identifiers"]["numerical"], lambda q, c=c: js_get(q, "column") == c) or {"column": c, "type": "range"}
                for c in cols("quasi_numerical")
            ],
        },
    }
    apply_suggestions(form, effective)

    dt = form.get("data_type")
    ctx = phase1.get("dataset_context") or {}
    if ctx.get("k") is not None and js_truthy(dt):
        form.change(f"{dt}.k_anonymize.k", ctx["k"])
    sl = ctx.get("suppression_limit")
    if sl is not None and js_truthy(dt):
        form.change(f"{dt}.suppression_limit", sl / 100 if js_to_number(sl) > 1 else sl)


def mount_review_panels(form: Form, column_types: dict[str, str]) -> None:
    """Mount effects of the SKALD panel on the review stage.

    React runs child effects before the parent's, so ChunkingParameters writes
    `size` before SKALD writes `pass`. Neither overwrites an existing value.
    """
    ops = form.get("operations")
    dt = form.get("data_type")
    if not (isinstance(ops, list) and "SKALD" in ops and js_truthy(dt)):
        return
    numeric = {"int", "float", "integer", "double", "number"}
    qis = form.get(dt, "quasi_identifiers")
    if isinstance(qis, list):
        for option in qis:
            if (column_types.get(js_prop_key(option)) or "").lower() in numeric:
                cur = form.get(dt, "size", option)
                if cur is UNDEFINED or cur is None or cur == "":
                    form.change(f"{dt}.size.{js_prop_key(option)}", 10 if option == "PIN Code" else 2)
    # skaldPassSlice initial passMode is "no_bounds"
    if not js_truthy(form.get(dt, "pass")):
        form.change(f"{dt}.pass", "no_bounds")


# --------------------------------------------------------------------------- #
# Run blockers — utils/runValidation.ts, utils/maskingValidation.ts
# --------------------------------------------------------------------------- #


def _escape_regex(s: Any) -> str:
    text = "" if s is None or s is UNDEFINED else (js_prop_key(s) if not isinstance(s, str) else s)
    return re.sub(r"[.*+?^${}()|\[\]\\]", lambda m: "\\" + m.group(0), text)


def pattern_to_regex(p: Any) -> str:
    """Masking/CharacterSelector.tsx patternToRegex."""
    if not isinstance(p, dict):
        return ""
    t = p.get("type")
    if t == "before" and js_truthy(p.get("delimiter")):
        return f"^.+?(?={_escape_regex(p.get('delimiter'))})"
    if t == "after" and js_truthy(p.get("delimiter")):
        return f"(?<={_escape_regex(p.get('delimiter'))}).+$"
    if t == "in_between" and (js_truthy(p.get("start")) or js_truthy(p.get("end"))):
        return f"(?<={_escape_regex(p.get('start'))}).+?(?={_escape_regex(p.get('end'))})"
    return ""


def normalize_regex_length(length: Any) -> Any:
    if length is None or length is UNDEFINED:
        return UNDEFINED
    if isinstance(length, str) and js_trim(length).lower() == "all":
        return "all"
    n = float(length) if is_js_number(length) else js_to_number(length)
    return int(n) if math.isfinite(n) and n == int(n) and n > 0 else UNDEFINED


def incomplete_masking_columns(values: dict) -> list[str]:
    dt = values.get("data_type")
    if not js_truthy(dt):
        return []
    ops = values.get("operations")
    if not isinstance(ops, list) or "masking" not in ops:
        return []
    cols = js_get(js_get(values, dt), "masking")
    if not isinstance(cols, list) or not cols:
        return []
    params = js_get(js_get(values, dt), "masking_params")
    params = params if isinstance(params, dict) else {}
    out = []
    for c in cols:
        if not isinstance(c, str):
            continue
        cp = params.get(c) or {}
        ctm = cp.get("characters_to_mask") if isinstance(cp, dict) else None
        if isinstance(ctm, list) and len(ctm) > 0:
            continue
        pats = cp.get("regex_patterns") if isinstance(cp, dict) else None
        pats = pats if isinstance(pats, list) else []
        if any(pattern_to_regex(p) != "" for p in pats):
            continue
        out.append(c)
    return out


def _missing_number(v: Any) -> bool:
    if v is UNDEFINED or v is None or v == "":
        return True
    return math.isnan(js_to_number(v))


def run_blockers(values: dict) -> list[tuple[str, str]]:
    """getRunBlockers for the tabular (non-DP, non-image) flow."""
    ops = values.get("operations") if isinstance(values.get("operations"), list) else []
    if "dp" in ops:
        raise SkipFile("The DP flow is not supported by this script.")
    if not [o for o in ops if o != "dp"]:
        return [("no-technique", "No technique is configured, so the run would return the dataset unchanged.")]
    dt = values.get("data_type")
    if not js_truthy(dt):
        return []
    if "SKALD" not in ops and "k_anonymize" not in ops:
        return []
    block = js_get(values, dt)
    if "SKALD" in ops and js_get(block, "pass") == "pass1":
        return []
    out = []
    k = js_get(js_get(block, "k_anonymize"), "k")
    if _missing_number(k) or js_to_number(k) < 1:
        out.append(("k-missing", "K has no value (1 or more)."))
    sl = js_get(block, "suppression_limit")
    if _missing_number(sl) or js_to_number(sl) < 0 or js_to_number(sl) > 1:
        out.append(("suppression-limit-missing", "Suppression limit has no value (a share between 0 and 1)."))
    return out


# --------------------------------------------------------------------------- #
# Summary — components/pages/Summary/Summary.tsx (+ summaryDefaults.ts,
# SKALD/transform.tsx, utils/convertStringsToNumbers.ts, utils/deepMerge.ts)
# --------------------------------------------------------------------------- #


def convert_strings_to_numbers(obj: Any) -> Any:
    if isinstance(obj, str):
        n = js_number(obj)
        return obj if math.isnan(n) else n
    if isinstance(obj, list):
        return [convert_strings_to_numbers(x) if x is not HOLE else HOLE for x in obj]
    if isinstance(obj, dict):
        return {k: convert_strings_to_numbers(obj[k]) for k in js_keys(obj)}
    return obj


def _js_in(key: str, target: Any) -> bool:
    if isinstance(target, dict):
        return key in target
    if isinstance(target, list):
        return (_is_array_index(key) and int(key) < len(target) and target[int(key)] is not HOLE) or key == "length"
    raise TypeError(f"Cannot use 'in' operator to search for '{key}' in {target!r}")


def deep_merge(target: dict, source: dict) -> dict:
    """utils/deepMerge.ts. Mutates `source` exactly as Object.assign does there.

    Only object-valued sources occur in the flows supported here (the SKALD
    defaults); an array-valued source would need JS's array/object spread quirks.
    """
    for key in js_keys(source):
        if isinstance(source[key], list):
            raise NotImplementedError("deepMerge with an array-valued default")
        if isinstance(source[key], dict) and _js_in(key, target):
            source[key].update(deep_merge(target[key], source[key]))
    return {**target, **source}


def transform_quasi_for_skald(selected: list, numerical: Any, column_types: dict, sizes: Any) -> dict:
    out: dict = {"categorical": [], "numerical": []}
    for option in selected:
        key = js_prop_key(option)
        ctype = column_types.get(key) or "string"

        def size() -> Any:
            for cand in (js_get(js_get(numerical, key), "size"), js_get(sizes, key)):
                if js_truthy(cand):
                    return cand
            return 2

        if ctype == "string":
            out["categorical"].append({"column": option})
        elif ctype in ("float", "int"):
            out["numerical"].append({"column": option, "type": ctype, "size": size()})
    return out


def transform_masking_for_config(columns: list, params: dict) -> list:
    out = []
    for column in columns:
        p = js_get(params, column)
        p = p if isinstance(p, dict) else {}
        mc = p.get("masking_char")
        result: dict = {"column": column, "masking_char": mc if js_truthy(mc) else "*", "apply_order": ["characters", "regex"]}
        ctm = p.get("characters_to_mask")
        chars: list = []
        if isinstance(ctm, list):
            chars = sorted((i for i in ctm if is_js_number(i) and i >= 1), key=float)
        if chars:
            result["characters_to_mask"] = chars
        pats = p.get("regex_patterns") if isinstance(p.get("regex_patterns"), list) else []
        def usable(x: Any) -> bool:
            # (p.type === "in_between" ? p.start || p.end : p.delimiter)
            if x.get("type") == "in_between":
                return js_truthy(x.get("start")) or js_truthy(x.get("end"))
            return js_truthy(x.get("delimiter"))

        valid = [x for x in pats if isinstance(x, dict) and usable(x)]
        if valid:
            conv = []
            for x in valid:
                regex = pattern_to_regex(x)
                if not regex:
                    continue
                o = dict(x)
                o["regex"] = regex
                if js_truthy(x.get("masking_char")):
                    o["masking_char"] = x["masking_char"]
                if x.get("type") in ("before", "after"):
                    norm = normalize_regex_length(x.get("length", UNDEFINED))
                    if norm is not UNDEFINED:
                        o["length"] = norm
                conv.append(o)
            result["regex_patterns"] = conv
        out.append(result)
    return out


FREE_TEXT_BLOCK = {
    "staged_input_path": "output/sanitized_input.csv",
    "minimum_confidence": 0.75,
    "on_failure": "fail",
    "audit_output_path": "output/anonymization_audit.json",
}


def summary_build(values: dict, column_types: dict[str, str]) -> dict:
    """What Summary dispatches to updateFormValues — the config the UI submits."""
    ops = values.get("operations") or []
    dt = values.get("data_type")
    if "dp" in ops:
        raise SkipFile("The DP flow is not supported by this script.")
    if "k_anonymize" in ops:
        raise SkipFile("The ARX flow is not supported by this script.")

    initial: dict = {}
    if "SKALD" in ops:
        block = js_get(values, dt)
        k = js_get(js_get(block, "k_anonymize"), "k")
        sl = js_get(block, "suppression_limit")
        if js_truthy(dt):
            initial = {
                js_prop_key(dt): {
                    "k_anonymize": {"k": 15 if k is UNDEFINED or k is None else k},
                    "suppression_limit": 0.01 if sl is UNDEFINED or sl is None else sl,
                }
            }

    final = convert_strings_to_numbers(values)
    for key in ("fetch_url", "dataset_type", "dataset_name"):
        final.pop(key, None)

    dtk = js_prop_key(dt) if js_truthy(dt) else None
    b = final.get(dtk) if dtk else None
    active = values.get("operations") or []
    if dtk and js_truthy(b) and isinstance(b, dict):
        if "suppress" not in active:
            b.pop("suppress", None)
        if "hashing_with_salt" not in active:
            b.pop("hashing_with_salt", None)
        if "encrypt" not in active:
            b.pop("encrypt", None)
            b.pop("encrypt_params", None)
        if "masking" not in active:
            b.pop("masking", None)
            b.pop("masking_params", None)
        if "tokenization" not in active:
            b.pop("tokenization", None)
        if "charcloak" not in active:
            b.pop("charcloak", None)
        if "free_text_anonymization" not in active:
            b.pop("free_text_anonymization", None)
        if "SKALD" not in active:
            for key in ("quasi_identifiers", "generalize", "categorical_hierarchies"):
                b.pop(key, None)

    b = final.get(dtk) if dtk else None
    b = b if isinstance(b, dict) else {}

    if "SKALD" in ops and js_truthy(b.get("quasi_identifiers", UNDEFINED)):
        qis = b["quasi_identifiers"]
        if isinstance(qis, list):
            b["quasi_identifiers"] = transform_quasi_for_skald(qis, b.get("numerical", UNDEFINED), column_types, b.get("size") or {})
            b.pop("numerical", None)
        fixed = b.get("fixed_bins")
        if isinstance(fixed, dict):
            cleaned = {k: v for k, v in fixed.items() if isinstance(v, list) and len(v) > 0}
            if cleaned:
                b["fixed_bins"] = cleaned
            else:
                b.pop("fixed_bins", None)

    if "masking" in ops and js_truthy(b.get("masking", UNDEFINED)):
        if isinstance(b["masking"], list):
            b["masking"] = transform_masking_for_config(b["masking"], b.get("masking_params") or {})
            b.pop("masking_params", None)

    if "encrypt" in ops and isinstance(b.get("encrypt"), list):
        enc = b["encrypt"]
        if enc and isinstance(enc[0], str):
            params = b.get("encrypt_params") or {}
            b["encrypt"] = [
                {js_prop_key(c): {"format_preserving": _fp(js_get(js_get(params, c), "format_preserving"))}} for c in enc
            ]
            b.pop("encrypt_params", None)

    if "tokenization" in ops and isinstance(b.get("tokenization"), list):
        tok = b["tokenization"]
        if tok and isinstance(tok[0], str):
            b["tokenization"] = [{"column": c, "prefix": "TK-", "digits": 8} for c in tok]

    if "free_text_anonymization" in ops and isinstance(b.get("free_text_anonymization"), list):
        fcols = b["free_text_anonymization"]
        b["free_text_anonymization"] = {"enabled": len(fcols) > 0, "columns": fcols, **FREE_TEXT_BLOCK}

    return deep_merge(final, initial)


def _fp(v: Any) -> Any:
    return False if v is UNDEFINED or v is None else v


def validate_final_config(config: Any) -> list[str]:
    """The run blockers, re-expressed on the submitted shape — used after a manual edit."""
    problems = []
    if not isinstance(config, dict):
        return ["The config must be a JSON object."]
    ops = config.get("operations")
    if not isinstance(ops, list) or not [o for o in ops if o != "dp"]:
        problems.append("No technique in `operations` — the run would return the dataset unchanged.")
        return problems
    if "dp" in ops or "k_anonymize" in ops:
        problems.append("DP and ARX flows are not supported by this script.")
    dt = config.get("data_type")
    block = js_get(config, dt) if isinstance(dt, str) else UNDEFINED
    if not isinstance(block, dict):
        problems.append("`data_type` must name a key holding the technique block.")
        return problems
    if "SKALD" in ops and block.get("pass") != "pass1":
        k = js_get(block.get("k_anonymize"), "k")
        if _missing_number(k) or js_to_number(k) < 1:
            problems.append("SKALD: k_anonymize.k must be 1 or more.")
        sl = block.get("suppression_limit", UNDEFINED)
        if _missing_number(sl) or not 0 <= js_to_number(sl) <= 1:
            problems.append("SKALD: suppression_limit must be between 0 and 1.")
    if "masking" in ops:
        for m in block.get("masking") or []:
            if not isinstance(m, dict):
                problems.append("masking entries must be objects.")
                continue
            has_chars = isinstance(m.get("characters_to_mask"), list) and m["characters_to_mask"]
            has_regex = any(isinstance(p, dict) and p.get("regex") for p in m.get("regex_patterns") or [])
            if not (has_chars or has_regex):
                problems.append(f"masking: column {m.get('column')!r} has no characters or regex rules, so nothing would be masked.")
    return problems


# --------------------------------------------------------------------------- #
# Crypto — src/utils/cryptoUtils.ts, src/utils/jobCrypto.ts
# --------------------------------------------------------------------------- #


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def b64url_nopad(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def fernet_encrypt(plaintext: bytes, key: bytes, *, iv: bytes | None = None, timestamp: int | None = None) -> str:
    """encryptWithFernet: AES key = FIRST 16 bytes, HMAC key = LAST 16 (the
    reverse of the Fernet spec — the enclave mirrors it), unpadded base64url."""
    if not plaintext:
        raise ValueError("Data ArrayBuffer is empty or invalid")
    if len(key) != 32:
        raise ValueError("Fernet key must be exactly 32 bytes")
    enc_key, sign_key = key[:16], key[16:]
    iv = iv if iv is not None else os.urandom(16)
    padder = sym_padding.PKCS7(128).padder()
    padded = padder.update(plaintext) + padder.finalize()
    enc = Cipher(algorithms.AES(enc_key), modes.CBC(iv)).encryptor()
    ct = enc.update(padded) + enc.finalize()
    ts = int(time.time()) if timestamp is None else timestamp
    basic = b"\x80" + struct.pack(">Q", ts) + iv + ct
    h = c_hmac.HMAC(sign_key, hashes.SHA256())
    h.update(basic)
    return b64url_nopad(basic + h.finalize())


def import_rsa_public_key(pem: str):
    body = re.sub(r"\s", "", pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", ""))
    if not body:
        raise ValueError("PEM key content is empty after removing headers")
    return load_der_public_key(base64.b64decode(body))


def rsa_oaep_encrypt(data: bytes, public_key) -> bytes:
    if len(data) > 190:
        raise ValueError(f"RSA-OAEP can only encrypt ~190 bytes. Got {len(data)} bytes.")
    return public_key.encrypt(data, asym_padding.OAEP(mgf=asym_padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))


def derive_chunk_nonce(base_iv: bytes, index: int) -> bytes:
    """(int.from_bytes(base_iv, "big") + index) % 2**96 — see deriveChunkNonce."""
    if len(base_iv) != 12:
        raise ValueError(f"base IV must be 12 bytes, got {len(base_iv)}")
    return ((int.from_bytes(base_iv, "big") + (index & 0xFFFFFFFF)) % (1 << 96)).to_bytes(12, "big")


def chunk_aad(session_id: str, index: int, total_chunks: int) -> bytes:
    return f"{session_id}:{index}:{total_chunks}".encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def chunk_digest_root(digests_hex: list[str]) -> str:
    return sha256_hex(b"".join(bytes.fromhex(d) for d in digests_hex))


def tee_public_key_fingerprint(pem: str) -> str:
    body = re.sub(r"\s", "", pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", ""))
    return sha256_hex(base64.b64decode(body))


def _atob(s: str) -> bytes:
    """atob(): forgiving base64 — whitespace ignored, padding optional."""
    s = re.sub(r"[\t\n\f\r ]", "", s)
    return base64.b64decode(s + "=" * (-len(s) % 4), validate=True)


def extract_public_key_from_claims(claims: dict) -> str:
    runtime = claims.get("x-ms-runtime")
    if not isinstance(runtime, dict):
        raise ValueError("x-ms-runtime claim not found or invalid")
    payload = runtime.get("client-payload")
    if not isinstance(payload, dict):
        raise ValueError("client-payload not found or invalid in x-ms-runtime")
    b64key = payload.get("public key")
    if not isinstance(b64key, str) or not b64key:
        raise ValueError("public key not found or invalid in client-payload")
    pem_body = _atob(b64key).decode("latin-1")
    if not pem_body:
        raise ValueError("Decoded public key is empty")
    formatted = "\n".join(re.findall(r".{1,64}", pem_body)) or pem_body
    return f"-----BEGIN PUBLIC KEY-----\n{formatted}\n-----END PUBLIC KEY-----"


@dataclass
class JobKeys:
    """Key material for one job. Held in memory only and never written anywhere."""

    data_aead: AESGCM
    output_aead: AESGCM
    base_iv: bytes
    output_base_iv: bytes
    config_ciphertext: str
    wrapped_key: str
    output_wrapped_key: str
    _data_key: bytearray | None = field(repr=False, default=None)

    def fernet(self, plaintext: bytes) -> str:
        if self._data_key is None:
            raise RuntimeError("Job key material has already been disposed.")
        return fernet_encrypt(plaintext, bytes(self._data_key))

    def dispose(self) -> None:
        # Best effort: Python cannot guarantee no other copy exists (the AESGCM
        # object keeps its own), but this drops the raw bytes we still hold.
        if self._data_key is not None:
            for i in range(len(self._data_key)):
                self._data_key[i] = 0
        self._data_key = None


def build_job_keys(config_bytes: bytes, public_key_pem: str) -> JobKeys:
    """buildJobKeys: ONE data key for Fernet config/URLs and GCM chunks, a
    separate output key, both RSA-OAEP-SHA256-wrapped to the attested middleware."""
    data_key = bytearray(os.urandom(32))
    output_key = bytearray(os.urandom(32))
    base_iv = os.urandom(12)
    output_base_iv = os.urandom(12)
    try:
        config_ct = fernet_encrypt(config_bytes, bytes(data_key))
        rsa = import_rsa_public_key(public_key_pem)
        wrapped = b64(rsa_oaep_encrypt(bytes(data_key), rsa))
        out_wrapped = b64(rsa_oaep_encrypt(bytes(output_key), rsa))
        return JobKeys(
            data_aead=AESGCM(bytes(data_key)),
            output_aead=AESGCM(bytes(output_key)),
            base_iv=base_iv,
            output_base_iv=output_base_iv,
            config_ciphertext=config_ct,
            wrapped_key=wrapped,
            output_wrapped_key=out_wrapped,
            _data_key=bytearray(data_key),
        )
    finally:
        for buf in (data_key, output_key):
            for i in range(len(buf)):
                buf[i] = 0


# --------------------------------------------------------------------------- #
# SSO token — utils/authStorage.ts (decodeJwtPayload, secondsUntilExpiry)
# --------------------------------------------------------------------------- #


def decode_jwt_payload(token: str) -> dict | None:
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        p = parts[1].replace("-", "+").replace("_", "/")
        payload = json.loads(base64.b64decode(p + "=" * (-len(p) % 4)))
    except Exception:
        return None
    return payload if isinstance(payload, dict) else None


class TokenHolder:
    """The bearer token, in memory only. Never printed, never written.

    A running process cannot see a later `export ANAMIKA_TOKEN=...`, so a token
    about to expire is replaced by pasting a fresh one at a hidden prompt.
    """

    def __init__(self, raw: str = "", *, token_file: Path | None = None, interactive: bool = True) -> None:
        self._token = ""
        self._sub: str | None = None
        self.token_file = token_file
        self.interactive = interactive
        self._accept(raw or self._read_file(), first=True)

    def _read_file(self) -> str:
        """{"access": ...} written by anamika_token_keeper.py, which alone refreshes it."""
        if not self.token_file:
            return ""
        try:
            return json.loads(self.token_file.read_text()).get("access") or ""
        except (OSError, ValueError):
            return ""

    def _reload(self) -> None:
        raw = self._read_file()
        if raw and raw != self._token:
            try:
                self._accept(raw)
            except ValueError:
                pass

    def _accept(self, raw: str, first: bool = False) -> None:
        raw = raw.strip()
        if raw.lower().startswith("bearer "):
            raw = raw[7:].strip()
        payload = decode_jwt_payload(raw)
        if payload is None:
            raise ValueError("That is not a JWT (expected three base64url segments).")
        sub = payload.get("sub")
        if not first and self._sub and sub and sub != self._sub:
            # Jobs are owner-scoped: a different user's token would 404 on this job.
            raise ValueError("That token belongs to a different user (sub differs).")
        self._token = raw
        self._sub = sub or self._sub

    def seconds_left(self) -> int | None:
        payload = decode_jwt_payload(self._token)
        if not payload or not is_js_number(payload.get("exp")):
            return None
        return round(payload["exp"] - time.time())

    def ensure(self, need_s: float, purpose: str, *, key_at_risk: bool = False) -> str:
        if self.token_file:
            # The keeper renews ~60s before expiry; wait for it rather than prompt.
            deadline = time.monotonic() + (600 if key_at_risk else 120)
            while True:
                self._reload()
                left = self.seconds_left()
                if left is None or left >= need_s:
                    return self._token
                if time.monotonic() > deadline or not self.token_file.exists():
                    raise AbortBatch(f"No fresh token in {self.token_file} for {purpose} — is anamika_token_keeper.py running?")
                time.sleep(3)
        if not self.interactive:
            left = self.seconds_left()
            if left is None or left >= need_s:
                return self._token
            raise AbortBatch(f"SSO token too close to expiry for {purpose}.")
        while True:
            left = self.seconds_left()
            if left is None or left >= need_s:
                return self._token
            state = "has expired" if left <= 0 else f"expires in {left}s"
            print(f"\n  ! Your SSO token {state}; {purpose} needs at least {math.ceil(need_s)}s.")
            if key_at_risk:
                print("    This run's output key exists only in this process. Supply a token rather than")
                print("    quitting, or the anonymised output can never be decrypted.")
            print("    Copy a fresh access token from the Anamika tab (it is not echoed or stored).")
            try:
                raw = getpass.getpass("    Fresh token (empty to give up): ")
            except (EOFError, KeyboardInterrupt):
                raw = ""
            if not raw.strip():
                if key_at_risk and not confirm("    Give up on this job and lose its output?"):
                    continue
                raise AbortBatch("No fresh SSO token supplied.")
            try:
                self._accept(raw)
            except ValueError as e:
                print(f"    {e}")


# --------------------------------------------------------------------------- #
# HTTP
# --------------------------------------------------------------------------- #


def describe_error(res: requests.Response, fallback: str) -> str:
    """Middleware and enclave errors both use {title, description}."""
    try:
        body = res.json()
        return body.get("description") or body.get("title") or fallback
    except Exception:
        return fallback


class Middleware:
    def __init__(self, base_url: str, token: TokenHolder) -> None:
        self.base = base_url.rstrip("/")
        self.token = token
        self.http = requests.Session()

    def request(self, method: str, path: str, *, need_s: float = TOKEN_LEAD_S, purpose: str = "this request",
                key_at_risk: bool = False, timeout: Any = (15, 120), **kw) -> requests.Response:
        # utils/authInterceptor.ts attaches the bearer to every request addressed
        # to the middleware, and only to those.
        bearer = self.token.ensure(need_s, purpose, key_at_risk=key_at_risk)
        headers = dict(kw.pop("headers", {}) or {})
        headers["Authorization"] = f"Bearer {bearer}"
        return self.http.request(method, f"{self.base}{path}", headers=headers, timeout=timeout, **kw)

    def json_or_raise(self, res: requests.Response, fallback: str) -> Any:
        if not res.ok:
            # Enough to tell which hop answered: a proxy error page names itself.
            hops = ", ".join(f"{h}={res.headers[h]}" for h in ("Server", "Via") if h in res.headers)
            body = "" if "json" in res.headers.get("Content-Type", "") else " ".join(res.text.split())[:160]
            detail = "; ".join(x for x in (f"after {res.elapsed.total_seconds():.0f}s", hops, body) if x)
            raise RuntimeError(f"{describe_error(res, fallback)} (HTTP {res.status_code}; {detail})")
        return res.json()


# --------------------------------------------------------------------------- #
# Attestation — fleet/thunks/fetchFleetKeysThunk.ts, MAAVerification.tsx,
# AttestationPolicyValidator.ts, fetchJWT/thunks/fetchReferenceValuesThunk.ts
# --------------------------------------------------------------------------- #

REQUIRED_ATTESTATION_TYPE = "sevsnpvm"
ACCEPTED_COMPLIANCE = ("azure-compliant-cvm", "azure-compliant-uvm")


@dataclass
class VerifiedMiddleware:
    public_key_pem: str
    fingerprint: str
    code_identity_verified: bool
    issuer: str
    launch_measurement: str | None


def _b64url_json(seg: str) -> dict:
    return json.loads(base64.urlsafe_b64decode(seg + "=" * (-len(seg) % 4)))


def _fetch_maa_jwks() -> dict:
    # No bearer here: the MAA host is a third party (see authInterceptor.ts).
    try:
        disc = requests.get(f"{MAA_ISSUER}/.well-known/openid-configuration", timeout=30)
        disc.raise_for_status()
        jwks_uri = disc.json().get("jwks_uri")
        if not jwks_uri:
            raise ValueError("Discovery document has no jwks_uri")
        if urllib.parse.urlsplit(jwks_uri)[:2] != urllib.parse.urlsplit(MAA_ISSUER)[:2]:
            raise ValueError(f"Discovery document points jwks_uri off-issuer: {jwks_uri}")
        r = requests.get(jwks_uri, timeout=30)
        r.raise_for_status()
        return r.json()
    except Exception as discovery_error:
        try:
            r = requests.get(f"{MAA_ISSUER}/certs", timeout=30)
            r.raise_for_status()
            return r.json()
        except Exception as certs_error:
            raise RuntimeError(
                f"Failed to fetch the attestation signing keys from {MAA_ISSUER}. "
                f"Discovery: {discovery_error}. Direct /certs: {certs_error}."
            )


def verify_jwt_with_maa(token: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT format")
    header = _b64url_json(parts[0])
    kid = header.get("kid")
    if not kid:
        raise ValueError("JWT header missing key ID (kid)")
    jwks = _fetch_maa_jwks()
    if not isinstance(jwks.get("keys"), list):
        raise ValueError("Invalid JWKS format")
    jwk = next((k for k in jwks["keys"] if k.get("kid") == kid), None)
    if jwk is None:
        raise ValueError(f"Key with kid {kid} not found in JWKS")
    alg = header.get("alg") or "RS256"
    key = pyjwt.PyJWK(jwk, algorithm=alg)
    try:
        # jose jwtVerify: signature, issuer, exp and nbf; no audience, no iat age.
        return pyjwt.decode(token, key.key, algorithms=[alg], issuer=MAA_ISSUER,
                            options={"verify_aud": False, "verify_iat": False, "require": []})
    except pyjwt.ExpiredSignatureError:
        raise ValueError("JWT token has expired")
    except pyjwt.PyJWTError as e:
        raise ValueError(f"JWT verification failed: {e}")


def _isolation(claims: dict) -> dict:
    iso = claims.get("x-ms-isolation-tee")
    if not isinstance(iso, dict):
        raise ValueError("Attestation token has no x-ms-isolation-tee claim — it does not describe a confidential VM.")
    return iso


def verify_hardware(claims: dict) -> None:
    iso = _isolation(claims)
    at = str(iso.get("x-ms-attestation-type") or "").lower()
    if at != REQUIRED_ATTESTATION_TYPE:
        raise ValueError(f'Not an SEV-SNP enclave: x-ms-attestation-type is "{at or "absent"}".')
    comp = str(iso.get("x-ms-compliance-status") or "").lower()
    if comp not in ACCEPTED_COMPLIANCE:
        raise ValueError(f'Attestation is not Azure-compliant: x-ms-compliance-status is "{comp or "absent"}".')
    raw = iso.get("x-ms-sevsnpvm-is-debuggable")
    if raw is None:
        raise ValueError("Attestation token does not state whether the VM is debuggable.")
    debuggable = raw if isinstance(raw, bool) else str(raw).lower() == "true"
    if debuggable:
        raise ValueError("The confidential VM is DEBUGGABLE — the host can read guest memory. Refusing to proceed.")


def validate_attestation_policy(claims: dict, mw: Middleware) -> tuple[bool, str | None]:
    verify_hardware(claims)
    try:
        res = mw.request("GET", "/enclave/referencevalues", purpose="fetching reference values")
        res.raise_for_status()
        value = res.json().get("value")
        if not value:
            raise ValueError("Reference values not found in response")
        ref = json.loads(value)
    except Exception:
        return False, None
    lm = ref.get("launch_measurement") if isinstance(ref, dict) else None
    if not lm:
        return False, None
    actual = _isolation(claims).get("x-ms-sevsnpvm-launchmeasurement")
    if not actual:
        raise ValueError("Launch measurement missing from the attestation token.")
    if str(actual).lower() != str(lm).lower():
        raise ValueError("Launch measurement mismatch — the VM is not running the expected image.")
    pcrs = ref.get("pcrs")
    if isinstance(pcrs, dict) and pcrs:
        got = claims.get("x-ms-azurevm-attested-pcr-values")
        if not got:
            raise ValueError("PCR values missing from the attestation token.")
        for name, want in pcrs.items():
            if not got.get(name):
                raise ValueError(f"{name} missing from the attestation token.")
            if got[name] != want:
                raise ValueError(f"{name} mismatch.")
    if ref.get("pcr15"):
        enc = (claims.get("x-ms-runtime") or {}).get("client-payload", {}).get("tpm_values")
        if not enc:
            raise ValueError("TPM values missing from the attestation token.")
        try:
            tpm = json.loads(_atob(enc).decode("latin-1"))
        except Exception:
            raise ValueError("Could not parse the TPM values in the attestation token.")
        if not tpm.get("15"):
            raise ValueError("PCR15 missing from the TPM values.")
        if str(tpm["15"]).lower() != str(ref["pcr15"]).lower():
            raise ValueError("PCR15 mismatch — the application layer is not what we expect.")
    return True, lm


def fetch_attestation(mw: Middleware) -> VerifiedMiddleware:
    try:
        res = mw.request("GET", "/attestation", purpose="attestation")
    except requests.RequestException as e:
        raise RuntimeError(f"Could not reach the middleware's attestation endpoint: {e}")
    if res.status_code == 503:
        raise RuntimeError(
            f"{describe_error(res, 'Attestation unavailable')}: uploading is not safe until the middleware can prove what it is."
        )
    if not res.ok:
        raise RuntimeError(f"Could not reach the middleware's attestation endpoint (HTTP {res.status_code})")
    body = res.json()
    if not body.get("maa_jwt"):
        raise RuntimeError("The attestation response contained no token.")

    payload = verify_jwt_with_maa(body["maa_jwt"])
    code_ok, lm = validate_attestation_policy(payload, mw)
    claims = {k: v for k, v in payload.items() if k not in ("iss", "exp", "iat", "nbf", "aud")}
    pem = extract_public_key_from_claims(claims)
    fp = tee_public_key_fingerprint(pem)
    if body.get("public_key") and tee_public_key_fingerprint(body["public_key"]) != fp:
        raise RuntimeError("The advertised public_key does not match the key inside the attestation token — refusing to encrypt to it.")
    if body.get("fingerprint") and body["fingerprint"] != fp:
        raise RuntimeError("The advertised fingerprint does not match the attested public key — refusing to encrypt to it.")
    return VerifiedMiddleware(pem, fp, code_ok, payload.get("iss", ""), lm)


# --------------------------------------------------------------------------- #
# Job, upload, poll, download
# --------------------------------------------------------------------------- #


def flatten_quoted_newlines(data: bytes) -> tuple[bytes, int]:
    """Replace line breaks inside quoted CSV fields with one space; returns (bytes, count).

    A DEVIATION from the UI, which uploads the file as-is. The enclave's
    free-text step writes its staged CSV without quoting embedded line breaks,
    so every multi-line value comes back split into fragment rows. Only bytes
    inside a quoted field change (CRLF, LF or CR -> " "); record separators and
    everything else stay byte-identical. Safe on UTF-8: '"', '\\r' and '\\n'
    never occur inside a multi-byte sequence.
    """
    out = bytearray()
    in_quotes = False
    count = 0
    i, n = 0, len(data)
    while i < n:
        b = data[i]
        if b == 0x22:  # '"' — an escaped "" toggles twice, which is a no-op
            in_quotes = not in_quotes
            out.append(b)
        elif in_quotes and b in (0x0D, 0x0A):
            if b == 0x0D and i + 1 < n and data[i + 1] == 0x0A:
                i += 1
            out.append(0x20)
            count += 1
        else:
            out.append(b)
        i += 1
    return bytes(out), count


def create_job(mw: Middleware, keys: JobKeys, filename: str) -> dict:
    """submitJob, upload mode. URLs are encrypted only once the job_id exists."""
    body = {
        "application": "skald",
        "ingest_mode": "upload",
        "config_ciphertext": keys.config_ciphertext,
        "filename": filename,
        "base_iv": b64(keys.base_iv),
        "output_base_iv": b64(keys.output_base_iv),
        "wrapped_key": keys.wrapped_key,
        "output_wrapped_key": keys.output_wrapped_key,
        "format": "csv",
    }
    res = mw.request("POST", "/jobs", json=body, purpose="creating the job")
    return mw.json_or_raise(res, "Failed to create job")


class _Terminal(Exception):
    pass


def upload_dataset(mw: Middleware, job_id: str, data: bytes, filename: str, keys: JobKeys, urls_ct: dict,
                   log: Callable[[str], None]) -> dict:
    """datasetUploadWorker.ts run(): init, PUT each chunk, complete."""
    base = f"/jobs/{job_id}/upload"
    size = len(data)
    total = max(1, math.ceil(size / CHUNK_SIZE))
    # The worker captures one token for the whole upload, checked up front with
    # the size-scaled margin — so init and complete ask for no more than that.
    res = mw.request("POST", f"{base}/init", json={
        "total_bytes": size, "chunk_size": CHUNK_SIZE, "total_chunks": total,
        "filename": filename, "urls_ciphertext": urls_ct,
    }, need_s=5, purpose="upload init", key_at_risk=True)
    if not res.ok:
        raise RuntimeError(describe_error(res, f"Upload init failed (HTTP {res.status_code})"))

    digests: list[str] = [""] * total
    for index in range(total):
        start, end = index * CHUNK_SIZE, min((index + 1) * CHUNK_SIZE, size)
        label = f"Chunk {index + 1}/{total}"
        last_error: Exception | None = None
        for attempt in range(RETRIES):
            try:
                # Re-slice and re-encrypt on every attempt, as the worker does.
                plaintext = data[start:end]
                pt_digest = sha256_hex(plaintext)
                ct = keys.data_aead.encrypt(derive_chunk_nonce(keys.base_iv, index), plaintext,
                                            chunk_aad(job_id, index, total))
                del plaintext
                need = min(45, 8 + (end - start) / 250_000)
                r = mw.request("PUT", f"{base}/chunk/{index}", data=ct, headers={
                    "Content-Type": "application/octet-stream",
                    # Middleware checks ciphertext, enclave checks plaintext. Not interchangeable.
                    "X-Chunk-SHA256": sha256_hex(ct),
                    "X-Chunk-Plaintext-SHA256": pt_digest,
                }, timeout=(15, CHUNK_TIMEOUT_S), need_s=need, purpose=f"uploading {label.lower()}", key_at_risk=True)
                if r.status_code == 413:
                    raise _Terminal(f"The server rejected this {round((end - start) / MB)} MB chunk as too large (HTTP 413).")
                if not (200 <= r.status_code < 300):
                    raise RuntimeError(describe_error(r, f"Chunk upload failed (HTTP {r.status_code})"))
                digests[index] = pt_digest
                last_error = None
                break
            except _Terminal as e:
                raise RuntimeError(f"{label}: {e}")
            except requests.Timeout:
                last_error = RuntimeError(f"Chunk upload timed out after {CHUNK_TIMEOUT_S}s")
            except requests.RequestException:
                last_error = RuntimeError("Network error while uploading chunk")
            except RuntimeError as e:
                last_error = e
            if attempt < RETRIES - 1:
                time.sleep(2 ** attempt)  # 1s, 2s
        if last_error is not None:
            raise RuntimeError(f"{label}: {last_error}")
        log(f"uploaded {label.lower()} ({end - start:,} bytes)")

    res = mw.request("POST", f"{base}/complete", json={"chunk_digest_root": chunk_digest_root(digests)},
                     need_s=5, purpose="upload finalisation", key_at_risk=True)
    if not res.ok:
        raise RuntimeError(describe_error(res, f"Upload finalisation failed (HTTP {res.status_code})"))
    return res.json()


def _output_url(job: dict) -> str | None:
    """DirectOutput.tsx: the job's own output_url wins over the status payload."""
    return job.get("output_url") or (((job.get("result") or {}).get("outputs") or {}).get("direct") or {}).get("outputBlobUrl")


def poll_job(mw: Middleware, job_id: str, log: Callable[[str], None], timeout_s: float) -> dict:
    last_state = None
    started = time.monotonic()
    failures = 0
    while True:
        try:
            r = mw.request("GET", f"/jobs/{job_id}", need_s=20, purpose="polling the job", key_at_risk=True, timeout=(15, 60))
            job = mw.json_or_raise(r, "Failed to fetch job status")
            failures = 0
        except (requests.RequestException, RuntimeError) as e:
            failures += 1
            if failures >= 10:
                raise RuntimeError(f"Lost contact with the middleware while polling: {e}")
            time.sleep(POLL_INTERVAL_S * 2)
            continue
        state = job.get("state")
        if state != last_state:
            extra = f" (queue position {job['queue_position']})" if job.get("queue_position") else ""
            log(f"job state: {state}{extra}")
            last_state = state
        if state in TERMINAL_JOB_STATES:
            if state == "COMPLETED" and not _output_url(job):
                # The pipeline reports success before the encrypted container is
                # published (DirectOutput.tsx) — give it a couple of minutes.
                for _ in range(24):
                    time.sleep(POLL_INTERVAL_S)
                    r = mw.request("GET", f"/jobs/{job_id}", need_s=20, purpose="polling the job", key_at_risk=True)
                    job = mw.json_or_raise(r, "Failed to fetch job status")
                    if _output_url(job):
                        break
            return job
        if timeout_s and time.monotonic() - started > timeout_s:
            raise RuntimeError(f"Gave up waiting after {int(timeout_s)}s; job {job_id} is still {state}.")
        time.sleep(POLL_INTERVAL_S)


def job_error_detail(mw: Middleware, job_id: str, job: dict) -> str:
    detail = job.get("error") or ""
    try:
        r = mw.request("GET", f"/jobs/{job_id}/events", need_s=10, purpose="fetching job events")
        if r.ok:
            events = r.json().get("events") or []
            tail = [e.get("detail") for e in events if e.get("detail")]
            if tail and tail[-1] not in detail:
                detail = f"{detail} — {tail[-1]}" if detail else tail[-1]
    except Exception:
        pass
    return detail or "no detail reported"


class _StreamBuffer:
    def __init__(self, it) -> None:
        self.it = it
        self.buf = bytearray()
        self.received = 0

    def read(self, n: int) -> bytes:
        while len(self.buf) < n:
            try:
                piece = next(self.it)
            except StopIteration:
                raise RuntimeError("Encrypted output ended unexpectedly — the file may be truncated.")
            self.buf += piece
            self.received += len(piece)
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def u32(self) -> int:
        return struct.unpack(">I", self.read(4))[0]


def decrypt_output_container(chunks, output_aead: AESGCM, sink) -> dict:
    """outputDownloadWorker.ts: SPIDROU1 container, per-chunk GCM + digests + root."""
    buf = _StreamBuffer(iter(chunks))
    if buf.read(8) != OUTPUT_MAGIC:
        raise RuntimeError("The downloaded file is not an ANAMIKA encrypted output container.")
    hlen = buf.u32()
    if hlen == 0 or hlen > OUTPUT_MAX_HEADER_BYTES:
        raise RuntimeError(f"Encrypted output header is out of range ({hlen} bytes).")
    header = json.loads(buf.read(hlen).decode("utf-8"))
    base_iv = base64.b64decode(header["base_iv"])
    total = header["total_chunks"]
    expected = header.get("chunk_digests") or []
    digests = []
    for index in range(total):
        ct = buf.read(buf.u32())
        try:
            pt = output_aead.decrypt(derive_chunk_nonce(base_iv, index), ct, chunk_aad(header["run_id"], index, total))
        except InvalidTag:
            raise RuntimeError("Could not decrypt the output. The decryption key for this run is missing or does not match.")
        d = sha256_hex(pt)
        if index < len(expected) and expected[index] and d != expected[index]:
            raise RuntimeError(f"Integrity check failed on chunk {index + 1} of {total}.")
        digests.append(d)
        sink(pt)
    if header.get("plaintext_sha256") and chunk_digest_root(digests) != header["plaintext_sha256"]:
        raise RuntimeError("Integrity check failed: the reassembled output does not match the enclave's checksum.")
    return header


def download_output(mw: Middleware, output_url: str, keys: JobKeys, dest: Path) -> dict:
    q = urllib.parse.quote(output_url, safe="-_.!~*'()")  # encodeURIComponent
    res = mw.request("GET", f"/enclave/output/download?url={q}", need_s=TOKEN_LEAD_S, purpose="downloading the output",
                     key_at_risk=True, stream=True, timeout=(15, 300))
    if not res.ok:
        if res.status_code == 401:
            raise RuntimeError(describe_error(res, "Your session has expired — please sign in again."))
        if res.status_code in (404, 410):
            raise RuntimeError(describe_error(res, "The anonymised output is no longer available — it may have expired."))
        raise RuntimeError(describe_error(res, f"Download failed (HTTP {res.status_code})"))
    part = dest.with_name(f".{dest.name}.part")
    try:
        with open(part, "wb") as fh:
            header = decrypt_output_container(res.iter_content(1024 * 1024), keys.output_aead, fh.write)
        os.replace(part, dest)
    finally:
        if part.exists():
            part.unlink()
    return header


# --------------------------------------------------------------------------- #
# Interaction
# --------------------------------------------------------------------------- #


INTERACTIVE = True
"""False under --non-interactive: no prompts. Defaults are taken where the task
defines one (all identifier candidates); anything that needs a human decision
is recorded in the review file instead, and nothing is uploaded unless it is
listed in --approvals with the hash of the exact config approved."""


def confirm(prompt: str) -> bool:
    if not INTERACTIVE:
        return False
    return input(f"{prompt} [y/N] ").strip().lower() in ("y", "yes")


def config_digest(config: Any) -> str:
    """Hash of the config as saved, which is what an approval refers to."""
    return sha256_hex(js_stringify(config, 2).encode("utf-8"))


def read_approvals(path: Path | None) -> dict[str, str]:
    """Lines of `<file.csv> <sha256 of saved config>`; '#' starts a comment."""
    if not path or not path.exists():
        return {}
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = line.split("#", 1)[0].split()
        if len(parts) == 2:
            out[parts[0]] = parts[1].lower()
    return out


def print_phase1(p1: dict, sample: ScanSample) -> None:
    cands = p1["individual_candidates"]
    if sample.sampled:
        total = f"~{sample.estimated_total_rows:,}" if sample.estimated_total_rows else "the full file"
        print(f"  note: the scan saw the first {sample.sampled_rows} rows of {total} only.")
    for n in p1["notes"]:
        print(f"  note: {n}")
    if not cands:
        print("  No individual identifier candidates.")
    for i, c in enumerate(cands, 1):
        bits = [x for x in (c.get("action"), c.get("confidence"), c.get("source")) if x]
        print(f"  [{i}] {c.get('column')}" + (f"  ({', '.join(bits)})" if bits else ""))
        if c.get("reason"):
            print(f"      {c['reason']}")
    for c in p1["composite_candidates"]:
        print(f"  composite: {' + '.join(c.get('columns') or [])} — {c.get('risk', '')}")
    for s in p1["sensitive_parameters"]:
        print(f"  sensitive: {s.get('column')} — {s.get('reason', '')}")


def choose_identifiers(p1: dict, columns: list[str]) -> list[str]:
    cands = [c.get("column") for c in p1["individual_candidates"] if isinstance(c.get("column"), str)]
    if not INTERACTIVE:
        return cands
    while True:
        ans = input("  Confirm identifiers — Enter = all listed, or numbers/column names (comma-separated), 'none', 's' to skip: ").strip()
        if ans == "":
            return cands
        if ans.lower() == "s":
            raise SkipFile("Skipped at identifier confirmation.")
        if ans.lower() == "none":
            return []
        picked, bad = [], []
        for tok in (t.strip() for t in ans.split(",")):
            if not tok:
                continue
            if tok.isdigit() and 1 <= int(tok) <= len(cands):
                picked.append(cands[int(tok) - 1])
            elif tok in columns:
                picked.append(tok)
            else:
                bad.append(tok)
        if bad:
            print(f"  Not a candidate number or column: {', '.join(bad)}")
            continue
        return list(dict.fromkeys(picked))


def _parse_positions(text: str) -> list[int] | None:
    out: set[int] = set()
    for part in (p.strip() for p in text.split(",")):
        if not part:
            continue
        m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            if a < 1 or b < a:
                return None
            out.update(range(a, b + 1))
        elif part.isdigit() and int(part) >= 1:
            out.add(int(part))
        else:
            return None
    return sorted(out) or None


def resolve_blockers(form: Form, rows: list[dict]) -> list[str]:
    """Supply what the UI's Run button would refuse to go without.

    Non-interactive: nothing is filled in. The unresolved items are returned so
    they reach the review file, and Summary's merged defaults (k=15, 0.01) are
    what the saved config will show — to be confirmed or changed at approval.
    """
    if not INTERACTIVE:
        needs = []
        for bid, msg in run_blockers(form.values):
            if bid == "no-technique":
                raise SkipFile("The assistant configured no technique for this file (the UI blocks an empty run).")
            needs.append(f"{bid}: {msg} The saved config carries Summary's default; confirm or change it.")
        for col in incomplete_masking_columns(form.values):
            needs.append(f"masking-incomplete: '{col}' has no character positions; choose them before approval.")
        return needs
    dt = form.get("data_type")
    for col in incomplete_masking_columns(form.values):
        samples = list(dict.fromkeys(str(r.get(col, "")) for r in rows if r.get(col)))[:3]
        print(f"  Masking '{col}' has no character positions, so nothing would be masked (the UI blocks this).")
        for s in samples:
            print(f"      {s}\n      {''.join(str((i + 1) % 10) for i in range(len(s)))}")
        while True:
            ans = input("  1-based positions to mask (e.g. 1-4,7), or 's' to skip this file: ").strip()
            if ans.lower() == "s":
                raise SkipFile(f"Masking for '{col}' left incomplete.")
            pos = _parse_positions(ans)
            if pos:
                form.change(f"{dt}.masking_params.{col}.characters_to_mask", pos)
                break
            print("  Could not read that.")
    for bid, msg in run_blockers(form.values):
        if bid == "no-technique":
            raise SkipFile("The assistant configured no technique for this file (the UI blocks an empty run).")
        if bid == "k-missing":
            print(f"  {msg} The assistant never supplies k (dataset_context is absent), so the UI makes you enter it.")
            while True:
                ans = input("  k for SKALD (integer ≥ 1), or 's' to skip: ").strip()
                if ans.lower() == "s":
                    raise SkipFile("No k given.")
                if re.fullmatch(r"\d+", ans) and int(ans) >= 1:
                    form.change(f"{dt}.k_anonymize.k", int(ans))
                    break
        if bid == "suppression-limit-missing":
            while True:
                ans = input("  Suppression limit (0–1, e.g. 0.01), or 's' to skip: ").strip()
                if ans.lower() == "s":
                    raise SkipFile("No suppression limit given.")
                n = js_number(ans)
                if ans and not math.isnan(n) and 0 <= n <= 1:
                    form.change(f"{dt}.suppression_limit", n)
                    break
    remaining = run_blockers(form.values) + [("masking", c) for c in incomplete_masking_columns(form.values)]
    if remaining:
        raise SkipFile(f"Unresolved configuration problems: {remaining}")
    return []


def edit_in_editor(text: str, where: Path) -> str:
    editor = os.environ.get("VISUAL") or os.environ.get("EDITOR") or "vi"
    tmp = where.with_name(f".{where.stem}.edit.json")
    tmp.write_text(text, encoding="utf-8")
    try:
        subprocess.call(shlex.split(editor) + [str(tmp)])
        return tmp.read_text(encoding="utf-8")
    finally:
        tmp.unlink(missing_ok=True)


def review_config(config: dict, config_path: Path) -> dict:
    """Print, then [a]pprove / [e]dit / [s]kip. Nothing is uploaded before approval."""
    if not INTERACTIVE:
        return config  # approval happens out of band, via --approvals
    while True:
        text = js_stringify(config, 2)
        print("\n" + "\n".join("    " + line for line in text.splitlines()))
        problems = validate_final_config(config)
        for p in problems:
            print(f"  ! {p}")
        ans = input("\n  [a]pprove / [e]dit / [s]kip file: ").strip().lower()
        if ans == "s":
            raise SkipFile("Skipped at config review.")
        if ans == "e":
            edited = edit_in_editor(text, config_path)
            try:
                config = json.loads(edited)
            except json.JSONDecodeError as e:
                print(f"  That is not valid JSON ({e}); keeping the previous version.")
            continue
        if ans == "a":
            if problems:
                print("  Fix the problems above first (edit), or skip.")
                continue
            return config


# --------------------------------------------------------------------------- #
# Per-file flow
# --------------------------------------------------------------------------- #


@dataclass
class Result:
    file: str
    rows: str = ""
    config: str = ""
    job_id: str = ""
    status: str = ""
    output: str = ""


def count_rows(path: Path) -> str:
    try:
        with open(path, newline="", encoding="utf-8-sig", errors="replace") as fh:
            return f"{max(sum(1 for _ in csv.reader(fh)) - 1, 0):,}"
    except Exception:
        return "?"


def generate_config(mw: Middleware, path: Path, data: bytes, preview: HeadPreview, review: dict) -> dict:
    """Steps 2-5: scan, confirm, suggest, and build the config the UI would submit.

    `review` collects what the assistant said and what still needs a decision.
    """
    sample = build_csv_scan_sample(data, SCAN_MAX_BYTES, SCAN_MAX_ROWS, SCAN_PROBE_BYTES)
    review["scan_sample"] = {"sampled": sample.sampled, "bytes": len(sample.body), "lines": sample.sampled_rows,
                             "estimated_total_rows": sample.estimated_total_rows}
    print(f"  Phase 1: scanning ({len(sample.body):,} bytes{' sample' if sample.sampled else ', whole file'})...")
    res = mw.request("POST", "/privacy/scan", files={"file": (path.name, sample.body, "text/csv")},
                     purpose="the privacy scan", timeout=(15, 900))
    p1 = normalise_phase1(mw.json_or_raise(res, "Privacy scan failed"))
    if not p1["session_id"]:
        raise SkipFile("The privacy scan returned no session_id.")
    print_phase1(p1, sample)
    review["phase1"] = p1
    if not (p1["individual_candidates"] or p1["composite_candidates"] or p1["sensitive_parameters"]):
        # The failure mode behind "0 columns, 0 rows" — an empty 200 that reads as "nothing sensitive".
        print("  ! The scan returned no candidates at all. That can mean the service saw no data.")
        if not confirm("  Continue with this file anyway?"):
            raise SkipFile("Empty Phase 1 result.")

    confirmed = choose_identifiers(p1, preview.columns)
    review["confirmed_identifiers"] = confirmed
    print(f"  Phase 2: suggesting techniques for {len(confirmed)} identifier(s)...")
    res = mw.request("POST", "/privacy/suggest", json={"session_id": p1["session_id"], "confirmed_identifiers": confirmed},
                     purpose="the technique suggestion", timeout=(15, 900))
    p2 = normalise_phase2(mw.json_or_raise(res, "Privacy suggestion failed"), p1["session_id"])
    review["phase2"] = p2
    for w in p2["conflict_warnings"] + p2["review_needed"]:
        print(f"  ! {w}")
    for n in p2["notes"]:
        print(f"  note: {n}")

    column_types = detect_all_column_types(preview.rows)
    try:
        form = seed_form(path.name, preview.columns)
        apply_phase2(form, p2, p1)
        mount_review_panels(form, column_types)
    except ValueError as e:
        raise SkipFile(f"The UI's form would reject this file: {e}")
    review["column_types"] = column_types
    review["needs_decision"] = resolve_blockers(form, preview.rows)
    return summary_build(form.values, column_types)


def process_file(path: Path, out_dir: Path, mw: Middleware, args, r: Result) -> Result:
    """Fills `r` as it goes, so a failure part-way still reports the job id."""
    stem = path.stem
    config_dir: Path = args.configs
    config_path = config_dir / f"{stem}.json"
    out_path = out_dir / f"{stem}_anonymised.csv"
    log = lambda m: print(f"  {m}")

    if out_path.exists() and not args.force and not args.dry_run:
        r.status, r.output = "skipped (output exists)", str(out_path)
        return r

    mw.token.ensure(TOKEN_LEAD_S, "starting this file")

    # 1. Pre-check — the same head parse the UI's direct-upload preview does.
    data = path.read_bytes()
    r.rows = count_rows(path)
    if len(data) > MAX_CSV_BYTES:
        raise SkipFile(f"{len(data) / MB:.0f} MB is over the {MAX_CSV_BYTES // MB} MB CSV limit.")
    preview = preview_csv_head(data, PREVIEW_BYTES, PREVIEW_ROWS_COUNT)
    if not preview.columns:
        raise SkipFile("No header row.")
    if not preview.rows:
        raise SkipFile("Header only — no readable records at the start of this file.")
    print(f"  {len(preview.columns)} columns, {r.rows} data rows, {len(data):,} bytes")

    # 2-5. Config: reuse a saved one, or generate it through the assistant.
    config = None
    if config_path.exists() and not args.dry_run:
        if args.use_saved_configs or not INTERACTIVE or input(f"  A saved config exists ({config_path.name}). [u]se it / [r]egenerate: ").strip().lower() == "u":
            config = json.loads(config_path.read_text(encoding="utf-8"))
            print("  Using the saved config.")
    if config is None:
        if not INTERACTIVE and not args.dry_run:
            raise SkipFile("No saved config — run --dry-run first and approve it.")
        review: dict = {"file": path.name}
        config = generate_config(mw, path, data, preview, review)
        review_dir = config_dir / "_review"
        review_dir.mkdir(exist_ok=True)
        review["config_sha256"] = config_digest(config)
        review["config_problems"] = validate_final_config(config)
        (review_dir / f"{stem}.review.json").write_text(js_stringify(review, 2), encoding="utf-8")
    config = review_config(config, config_path)

    # 6. Save exactly what was approved, in the UI's own export format.
    config_path.write_text(js_stringify(config, 2), encoding="utf-8")
    r.config = config_path.name
    print(f"  Saved {config_path} (sha256 {config_digest(config)[:12]}…)")
    if args.dry_run:
        r.status = "config saved (dry run)"
        return r

    if not INTERACTIVE:
        want = read_approvals(args.approvals).get(path.name)
        if not want:
            raise SkipFile("Not listed in the approvals file.")
        if want != config_digest(config):
            raise SkipFile("The saved config changed after it was approved.")
        problems = validate_final_config(config)
        if problems:
            raise SkipFile(f"Approved config fails validation: {problems}")

    # 7. Attest, create the job, upload, poll, download.
    print("  Verifying middleware attestation...")
    verified = fetch_attestation(mw)
    if verified.code_identity_verified:
        print(f"  Attested: SEV-SNP hardware + launch measurement pinned. Key sha256:{verified.fingerprint[:16]}…")
    else:
        print("  ! Attested hardware (genuine, compliant, non-debuggable SEV-SNP) but NOT code identity:")
        print("    /enclave/referencevalues publishes no launch measurement. The UI proceeds in this state.")
        if args.require_code_identity:
            raise SkipFile("--require-code-identity: code identity unverified.")

    keys = build_job_keys(js_stringify(config).encode("utf-8"), verified.public_key_pem)
    try:
        job = create_job(mw, keys, path.name)
        r.job_id = job["job_id"]
        print(f"  Job {r.job_id} created ({job.get('state')}).")
        urls_ct = {
            "blobUrl": keys.fernet(f"{ENCLAVE_UPLOAD_SCHEME}{r.job_id}".encode()),
            "keyVaultUrl": keys.fernet(ENCLAVE_NO_KEYVAULT.encode()),
            "outputContainerUrl": keys.fernet(ENCLAVE_DOWNLOAD_SENTINEL.encode()),
        }
    finally:
        keys.dispose()

    if args.flatten_newlines:
        data, flattened = flatten_quoted_newlines(data)
        if flattened:
            print(f"  --flatten-newlines: replaced {flattened:,} line break(s) inside quoted fields (upload copy only)")
    mw.token.ensure(min(45, 8 + len(data) / 250_000), f"uploading {len(data):,} bytes", key_at_risk=True)
    done = upload_dataset(mw, r.job_id, data, path.name, keys, urls_ct, log)
    del data
    log(f"upload complete; job {done.get('state')}")

    job = poll_job(mw, r.job_id, log, args.poll_timeout)
    if job.get("state") != "COMPLETED":
        r.status = f"{job.get('state')}: {job_error_detail(mw, r.job_id, job)}"
        return r
    url = _output_url(job)
    if not url:
        r.status = "COMPLETED but no output location was published"
        return r
    header = download_output(mw, url, keys, out_path)
    if header.get("filename") and not str(header["filename"]).lower().endswith(".csv"):
        print(f"  ! The enclave named its output {header['filename']!r}; saved as CSV anyway.")
    r.status, r.output = f"COMPLETED ({count_rows(out_path)} rows out)", str(out_path)
    return r


def print_summary(results: list[Result]) -> None:
    cols = ("file", "rows", "config", "job_id", "status", "output")
    table = [cols] + [tuple(getattr(r, c) for c in cols) for r in results]
    widths = [min(max(len(str(row[i])) for row in table), 60) for i in range(len(cols))]
    print()
    for n, row in enumerate(table):
        print("  ".join(str(v)[:60].ljust(w) for v, w in zip(row, widths)))
        if n == 0:
            print("  ".join("-" * w for w in widths))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Batch-anonymise CSVs through Anamika, exactly as the UI does.")
    ap.add_argument("--input", type=Path, default=Path("~/Downloads/Grievance_Unique_Files").expanduser())
    ap.add_argument("--output", type=Path, default=Path("~/Downloads/Anonymised_Grievance_Files").expanduser(),
                    help="where <name>_anonymised.csv is written")
    ap.add_argument("--configs", type=Path, default=Path("~/Downloads/grievance_configs").expanduser(),
                    help="where <name>.json configs and _review/ are kept")
    ap.add_argument("--middleware", default=MIDDLEWARE_URL)
    ap.add_argument("--dry-run", action="store_true", help="steps 1-6 only: generate, approve and save configs")
    ap.add_argument("--force", action="store_true", help="reprocess files whose _anonymised.csv exists")
    ap.add_argument("--use-saved-configs", action="store_true", help="reuse <name>.json from a dry run without asking")
    ap.add_argument("--require-code-identity", action="store_true", help="refuse when the launch measurement is unpublished")
    ap.add_argument("--poll-timeout", type=float, default=0, help="seconds to wait for a job (0 = no limit)")
    ap.add_argument("--only", nargs="*", help="process only these file names")
    ap.add_argument("--flatten-newlines", action="store_true",
                    help="NOT UI behaviour: replace line breaks inside quoted fields with a space in the "
                         "uploaded copy, working around the enclave splitting multi-line free text into rows")
    ap.add_argument("--non-interactive", action="store_true",
                    help="no prompts: dry runs write review files; real runs upload only configs listed in --approvals")
    ap.add_argument("--approvals", type=Path, help="file of `<name.csv> <config sha256>` lines (non-interactive runs)")
    ap.add_argument("--token-file", type=Path,
                    help="read the access token from this file, kept fresh by anamika_token_keeper.py")
    args = ap.parse_args(argv)

    global INTERACTIVE
    INTERACTIVE = not args.non_interactive
    if INTERACTIVE and not sys.stdin.isatty():
        print("This script is interactive; run it from a terminal, or pass --non-interactive.", file=sys.stderr)
        return 2
    if not INTERACTIVE and not args.dry_run and not args.approvals:
        print("--non-interactive uploads need --approvals.", file=sys.stderr)
        return 2
    raw = os.environ.get("ANAMIKA_TOKEN", "")
    if not raw and not args.token_file:
        print("Set ANAMIKA_TOKEN, or pass --token-file.", file=sys.stderr)
        return 2
    try:
        token = TokenHolder(raw, token_file=args.token_file, interactive=INTERACTIVE)
    except ValueError as e:
        print(f"Token: {e}", file=sys.stderr)
        return 2
    del raw
    os.environ.pop("ANAMIKA_TOKEN", None)  # keep it out of the editor's environment

    files = sorted(p for p in args.input.glob("*.csv") if p.is_file())
    if args.only:
        files = [p for p in files if p.name in set(args.only)]
    if not files:
        print(f"No CSV files in {args.input}", file=sys.stderr)
        return 1
    args.output.mkdir(parents=True, exist_ok=True)
    args.configs.mkdir(parents=True, exist_ok=True)
    mw = Middleware(args.middleware, token)

    results: list[Result] = []
    try:
        for i, path in enumerate(files, 1):
            print(f"\n[{i}/{len(files)}] {path.name}")
            r = Result(path.name)
            results.append(r)
            try:
                process_file(path, args.output, mw, args, r)
            except SkipFile as e:
                print(f"  skipped: {e}")
                r.status = f"skipped: {e}"
            except (AbortBatch, KeyboardInterrupt) as e:
                r.status = "aborted" + (f" (job {r.job_id} left running; its output cannot be decrypted)" if r.job_id else "")
                raise e
            except Exception as e:  # one failed file must not stop the batch
                print(f"  FAILED: {e}")
                r.status = f"failed: {e}"
    except (AbortBatch, KeyboardInterrupt) as e:
        print(f"\nBatch stopped: {e or 'interrupted'}")
    print_summary(results)
    return 0


if __name__ == "__main__":
    sys.exit(main())
