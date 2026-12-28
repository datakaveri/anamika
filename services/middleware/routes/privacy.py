import csv
import io
import json
import logging
import os
import threading
import uuid
from datetime import datetime, timezone, timedelta

import requests
from flask import jsonify, request, Response

import auth
import net_guard


# ── Config ────────────────────────────────────────────────────────────────────

def _llm_url():
    return os.getenv("LLM_SERVICE_URL", "http://172.19.0.6:5000").rstrip("/")

def _llm_url_fallback():
    return os.getenv("LLM_SERVICE_URL_FALLBACK", "http://20.192.5.52:5000").rstrip("/")

def _llm_timeout():
    return int(os.getenv("LLM_REQUEST_TIMEOUT", "180"))

def _chat_timeout():
    return int(os.getenv("LLM_CHAT_TIMEOUT", "180"))

def _connect_timeout():
    # Bounds the TCP connect separately from the read. A single int timeout
    # bounds BOTH, so a deallocated LLM VM (SYNs silently dropped) cost ~135 s
    # per URL, primary then fallback: every scan/chat took ~270 s to fail while
    # the user watched a spinner (journal, 2026-11-02). A live VM accepts the
    # connection in milliseconds, so 5 s only ever cuts off a dead one.
    return float(os.getenv("LLM_CONNECT_TIMEOUT", "5"))

def _with_connect_timeout(kwargs: dict) -> dict:
    t = kwargs.get("timeout")
    if isinstance(t, (int, float)):
        kwargs["timeout"] = (_connect_timeout(), t)
    return kwargs

def _nested_timeout():
    # The LLM service gives its model 280s (OLLAMA_NESTED_TIMEOUT) under a 300s
    # gunicorn timeout. Waiting a little past both means its own error — written
    # for the end user — arrives here, rather than this hop giving up first and
    # replacing it with a generic one.
    return int(os.getenv("LLM_NESTED_TIMEOUT", "310"))

def _auth_url():
    return os.getenv("AUTH_VM_URL", "https://auth.p3dx.iudx.org.in").rstrip("/")

def _auth_api_key():
    return os.getenv("HISTORY_API_KEY", "")


def _session_ttl_hours():
    return int(os.getenv("SESSION_TTL_HOURS", "24"))


#: Largest dataset the privacy assistant will scan, in bytes.
#:
#: Configurable rather than hard-coded because the ceiling is a product
#: decision, not a property of the code, and it had to be raised once already.
#: Note the whole file is held in memory here and posted onward to the LLM
#: service, so this bounds request memory on an 8-thread worker as well as
#: upload size — eight concurrent scans at the maximum is eight times this.
MAX_FILE_SIZE    = int(os.getenv("PRIVACY_MAX_FILE_MB", "40")) * 1024 * 1024
# The assistant reads a sample, never the dataset: the header plus this many rows,
# from at most SAMPLE_BYTES of the file. The browser already sends 10 rows; a cloud
# file is read only this far, so its size no longer matters (it used to be fetched
# whole and refused over PRIVACY_MAX_FILE_MB).
SAMPLE_ROWS      = int(os.getenv("PRIVACY_SAMPLE_ROWS", "10"))
SAMPLE_BYTES     = int(os.getenv("PRIVACY_SAMPLE_KB", "2048")) * 1024
MAX_CHAT_HISTORY = 20                # turns stored in session
CHAT_LLM_WINDOW  = 10               # turns sent to LLM

#: How many nested-JSON suggestions may be in flight at once.
#:
#: One takes ~3 minutes on the LLM VM's CPU, and this process has 8 threads in
#: total — the same 8 that serve chunk uploads and job polling. Without a cap,
#: a handful of users waiting on suggestions would starve every upload. Extra
#: callers get a 429 at once rather than queueing behind a model that runs one
#: request at a time anyway.
NESTED_MAX_CONCURRENT = int(os.getenv("NESTED_SUGGEST_MAX_CONCURRENT", "2"))
_nested_slots = threading.BoundedSemaphore(NESTED_MAX_CONCURRENT)

#: Form fields forwarded to /suggest-config/nested. Anything else is dropped, so
#: a caller cannot reach a parameter the LLM service adds later without this
#: route being changed to allow it.
_NESTED_FORM_FIELDS = ("dataset_name", "input_path", "ner_scrubbed_paths", "inventory_only", "async")

#: job_id -> owner_sub for nested suggestion jobs started through this route.
#:
#: A finished job's result carries example values from the user's records, so a
#: job id must not work as a bearer token for anyone who sees it. One gunicorn
#: worker serves this app, so a dict is shared by every request; a restart
#: forgets it, and the poll then answers 404 — the LLM drops finished jobs
#: within the hour anyway, so nothing durable is lost.
_nested_jobs: dict = {}
_nested_jobs_lock = threading.Lock()
_NESTED_JOBS_MAX = 1000


# ── Session store (in-memory, TTL-based) ──────────────────────────────────────

_sessions: dict = {}
_lock = threading.Lock()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _make_session(filename: str, csv_bytes: bytes, owner_sub: str | None = None) -> dict:
    sid = str(uuid.uuid4())
    now = _now()
    session = {
        "session_id":            sid,
        # Whoever uploaded the dataset. Sessions hold the raw CSV and the
        # generated config, so without an owner a session id is a bearer token
        # for someone else's data — and ids travel in URLs, logs and history.
        "owner_sub":             owner_sub,
        "created_at":            now.isoformat(),
        "expires_at":            (now + timedelta(hours=_session_ttl_hours())).isoformat(),
        "filename":              filename,
        "csv_bytes":             csv_bytes,
        "phase":                 1,
        "phase1_result":         None,
        "phase2_result":         None,
        "confirmed_identifiers":    None,
        "overrides":                [],
        "chat_history":             [],
        "categorical_hierarchies":  [],
        "k":                        None,
        "suppression_limit":        None,
    }
    with _lock:
        _sessions[sid] = session
    return session


def _get_session(session_id: str) -> dict | None:
    with _lock:
        session = _sessions.get(session_id)
        if not session:
            return None
        expires_at = datetime.fromisoformat(session["expires_at"])
        if _now() > expires_at:
            del _sessions[session_id]
            return None
        # Refresh TTL on every access
        session["expires_at"] = (_now() + timedelta(hours=_session_ttl_hours())).isoformat()
        return session


def _get_owned_session(session_id: str, owner_sub: str | None) -> dict | None:
    """A session, but only for the caller who created it.

    Returns None both when the session is missing and when it belongs to someone
    else, so callers answer 404 either way — confirming that a session id exists
    is itself a leak.

    Sessions created before ownership was recorded have `owner_sub` None and are
    readable by their creator's absence of identity; they expire within the TTL.
    """
    session = _get_session(session_id)
    if session is None:
        return None
    if session.get("owner_sub") != owner_sub:
        return None
    return session


def _purge_expired():
    now = _now()
    with _lock:
        stale = [sid for sid, s in _sessions.items()
                 if datetime.fromisoformat(s["expires_at"]) < now]
        for sid in stale:
            del _sessions[sid]


# ── Helpers ───────────────────────────────────────────────────────────────────

def _post_to_llm(path: str, **kwargs) -> requests.Response:
    """POST to LLM service, falling back to public IP if private VNet IP fails.

    Forwards the caller's X-Request-ID so a single UI action is traceable across
    both hops: the LLM service logs its per-request shapes under this id, and
    without it every downstream line reads `[-]`. Applied here rather than at
    each call site so /scan, /suggest, /chat and /build-hierarchy all get it.
    """
    rid = request.headers.get("X-Request-ID")
    if rid:
        headers = dict(kwargs.pop("headers", None) or {})
        headers.setdefault("X-Request-ID", rid)
        kwargs["headers"] = headers

    _with_connect_timeout(kwargs)
    primary  = _llm_url()
    fallback = _llm_url_fallback()
    try:
        return requests.post(f"{primary}{path}", **kwargs)
    except requests.exceptions.ConnectionError:
        logging.warning("LLM primary %s unreachable, trying fallback %s", primary, fallback)
        return requests.post(f"{fallback}{path}", **kwargs)


def _get_from_llm(path: str, **kwargs) -> requests.Response:
    """GET counterpart of _post_to_llm, with the same fallback and request id."""
    rid = request.headers.get("X-Request-ID")
    if rid:
        headers = dict(kwargs.pop("headers", None) or {})
        headers.setdefault("X-Request-ID", rid)
        kwargs["headers"] = headers
    _with_connect_timeout(kwargs)
    primary  = _llm_url()
    fallback = _llm_url_fallback()
    try:
        return requests.get(f"{primary}{path}", **kwargs)
    except requests.exceptions.ConnectionError:
        logging.warning("LLM primary %s unreachable, trying fallback %s", primary, fallback)
        return requests.get(f"{fallback}{path}", **kwargs)


def _call_chat_llm(payload: dict):
    """POST to the LLM `/chat` and parse it.

    Returns `(llm_result, None)` on success, or `(None, (json, status))` on any
    failure — so the two chat paths (session-scoped and the dataset-less general
    question) share one identical error contract instead of duplicating the
    timeout / non-200 / bad-JSON handling.
    """
    unavailable = (jsonify({"error": "CHAT_UNAVAILABLE",
                            "message": "AI assistant is temporarily unavailable."}), 503)
    try:
        resp = _post_to_llm("/chat", json=payload, timeout=_chat_timeout())
    except requests.exceptions.Timeout:
        logging.error("LLM /chat timeout")
        return None, unavailable
    except requests.exceptions.RequestException as e:
        logging.error("LLM /chat error: %s", e)
        return None, unavailable
    if resp.status_code != 200:
        logging.error("LLM /chat non-200 %s", resp.status_code)
        return None, unavailable
    try:
        return resp.json(), None
    except Exception:
        return None, unavailable


def _extract_username_from_request() -> str | None:
    """The caller's identity, via the one decoder that honours JWT_VERIFY.

    This used to decode the Keycloak token itself: the same
    `sub or username or email` chain as `auth.current_sub`, but *unconditionally
    unverified* and with no reference to JWT_VERIFY at all. That made the flag a
    lie in this file — switching signature checking on would have protected jobs
    while every privacy route carried on trusting whatever a caller pasted into
    the header. Session ownership is keyed on this value, so it is exactly the
    wrong place to skip verification: a checked front door and an unchecked side
    door onto the same lock.

    Behaviour is unchanged while JWT_VERIFY=0 — the chains are identical. The
    point is that the switch means what it says when someone flips it.

    The name stays because eleven call sites use it, and what mattered was one
    decoder, not one name.
    """
    return auth.current_sub()


def _fire_history(endpoint: str, payload: dict) -> None:
    """Fire-and-forget POST to the authVM history endpoint.

    Failures are logged but never propagate — history recording must never
    affect the response the user receives.
    """
    api_key = _auth_api_key()
    if not api_key:
        return

    def _send():
        try:
            requests.post(
                f"{_auth_url()}{endpoint}",
                json=payload,
                headers={"x-api-key": api_key, "Content-Type": "application/json"},
                timeout=10,
            )
        except Exception as e:
            logging.warning("History %s failed: %s", endpoint, e)

    threading.Thread(target=_send, daemon=True).start()


_TECHNIQUE_TO_ACTION = {
    "suppress":              "suppress",
    "tokenization":          "tokenization",
    "hash (hmac-sha-256)":   "hashing_with_salt",
    "hash":                  "hashing_with_salt",
    "charcloak":             "charcloak",
    "fpe (aes-ff1)":         "encrypt",
    "aes-256-gcm":           "encrypt",
    "masking (position-based)": "masking",
    "masking (pattern-based)":  "masking",
    "masking":               "masking",
    # Whole-column label, no params: the engine redacts PII inside the prose and
    # leaves the narrative. Absent here, _technique_to_action fell through to its
    # "suppress" default and a grievance narrative was marked for deletion.
    "free_text_anonymization": "free_text_anonymization",
}

_SOURCE_TO_CONFIDENCE = {
    "rule_engine":          "high",
    "cardinality_heuristic":"medium",
    "llm_analysis":         "medium",
}


def _technique_to_action(techniques: list) -> str:
    for t in techniques:
        key = t.lower().strip()
        if key in _TECHNIQUE_TO_ACTION:
            return _TECHNIQUE_TO_ACTION[key]
        for k, v in _TECHNIQUE_TO_ACTION.items():
            if k in key:
                return v
    return "suppress"


def _reason_to_category(reason: str) -> str:
    r = reason.lower()
    if "sensitive" in r:
        return "sensitive_attribute"
    if "cardinality" in r:
        return "quasi_identifier"
    if "direct identifier" in r or "id" in r:
        return "direct_identifier"
    return "direct_identifier"


def _normalize_phase1(llm_result: dict) -> dict:
    """Map LLM response field names to the shape the UI expects."""

    normalized_individuals = []
    for item in llm_result.get("individual_candidates", []):
        techniques = item.get("suggested_techniques", [])
        normalized_individuals.append({
            "column":     item.get("column", ""),
            "action":     _technique_to_action(techniques),
            "reason":     item.get("reason", ""),
            "confidence": _SOURCE_TO_CONFIDENCE.get(item.get("source", ""), "medium"),
            "category":   _reason_to_category(item.get("reason", "")),
            # Passed through verbatim: the UI shows the service's own wording, and
            # `action` above is a lossy one-of collapse of this list.
            "suggested_techniques": techniques,
        })

    normalized_insights = []
    for item in llm_result.get("context_insights", []):
        normalized_insights.append({
            "derived_column": item.get("column", item.get("derived_column", "")),
            "source_column":  item.get("derived_from", item.get("source_column", "")),
            "relationship":   item.get("relationship", ""),
            "explanation":    item.get("note") or item.get("recommendation") or item.get("explanation", ""),
        })

    result = dict(llm_result)
    result["individual_candidates"] = normalized_individuals
    result["context_insights"]      = normalized_insights
    return result


def get_session(session_id: str, owner_sub: str | None) -> dict | None:
    """Public accessor used by enclave-manager to look up session state.

    `owner_sub` is required rather than optional on purpose. This used to be an
    unowned lookup, which made it the way *around* the ownership check rather
    than a way through it: a session holds the raw uploaded CSV and the derived
    config, so a caller who guessed or was shown an id could read another user's
    dataset and inject hierarchies into their run. Making the parameter
    mandatory means a future call site cannot omit it by accident — it has to
    decide whose session it is asking for.
    """
    return _get_owned_session(session_id, owner_sub)


def normalize_hierarchies(hierarchies: list) -> dict:
    """Convert LLM array format to the flat dict the Rust k-anon engine expects.

    LLM format:  [{ "column": "blood group", "hierarchy": { "A+": [...] }, ... }]
    Engine format: { "blood group": { "A+": [...] } }
    """
    return {
        e["column"]: e["hierarchy"]
        for e in hierarchies
        if e.get("column") and isinstance(e.get("hierarchy"), dict)
    }


def _merge_masking_params(masking: list, masking_params: dict) -> list:
    """Fill in masking params for entries that only carry a column name.

    If the LLM returns a structured entry already, those values take precedence.
    If an entry is bare {"column": "DOB"}, pull full params from masking_params.
    """
    result = []
    for entry in masking:
        if not isinstance(entry, dict):
            continue
        col = entry.get("column")
        if col and col in masking_params:
            params = {k: v for k, v in masking_params[col].items() if k not in entry}
            result.append({**entry, **params})
        else:
            result.append(entry)
    return result


def _to_fraction(value) -> float | None:
    """Convert a suppression_limit percentage (e.g. 10) to a fraction (0.1)."""
    if value is None:
        return None
    try:
        v = float(value)
        return v / 100 if v > 1 else v
    except (TypeError, ValueError):
        return None


def _sample_csv(raw: bytes, truncated: bool) -> bytes:
    """Header plus the first SAMPLE_ROWS records of a CSV, re-written as UTF-8.

    Parsed with the csv module, so a quoted cell holding newlines is one record, not
    several. If `raw` was cut short and the parse reached its end, the last record may
    be half a row, so it is dropped. Works for any row count, header-only included.
    """
    text = raw.decode("utf-8-sig", errors="replace")
    if truncated and "\ufffd" in text[-4:]:
        text = text.rstrip("\ufffd")  # a multi-byte character split by the cut
    reader = csv.reader(io.StringIO(text, newline=""))
    records: list = []
    reached_end = True
    try:
        for record in reader:
            records.append(record)
            # Header + SAMPLE_ROWS rows, plus one more: seeing a record start after
            # the last one we keep proves that one was complete.
            if len(records) > SAMPLE_ROWS + 1:
                reached_end = False
                break
    except csv.Error:
        pass  # an unterminated quote at the cut: keep what parsed cleanly
    if not reached_end:
        records = records[: SAMPLE_ROWS + 1]
    elif truncated and len(records) > 1:
        records = records[:-1]
    out = io.StringIO()
    csv.writer(out, lineterminator="\n").writerows(records)
    return out.getvalue().encode("utf-8")


def _csv_counts(csv_bytes: bytes) -> tuple[int, int]:
    try:
        text = csv_bytes.decode("utf-8", errors="replace")
        reader = csv.reader(io.StringIO(text))
        headers = next(reader, [])
        row_count = sum(1 for _ in reader)
        return row_count, len(headers)
    except Exception:
        return 0, 0


def _get_unique_column_values(csv_bytes: bytes, column: str) -> list | None:
    try:
        text = csv_bytes.decode("utf-8", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        if column not in (reader.fieldnames or []):
            return None
        return sorted({row[column] for row in reader if row.get(column) is not None})
    except Exception:
        return None


def _infer_dtype(values: list) -> str:
    for v in values:
        if v == "":
            continue
        try:
            int(v); return "int"
        except ValueError:
            pass
        try:
            float(v); return "float"
        except ValueError:
            pass
        # Simple date heuristic: YYYY-MM-DD or DD/MM/YYYY patterns
        if len(v) >= 8 and (v.count("-") >= 2 or v.count("/") >= 2):
            return "date"
        return "string"
    return "string"


def _build_dataset_profile(csv_bytes: bytes, filename: str) -> dict:
    """Build the dataset_profile block the LLM /chat endpoint expects."""
    try:
        text = csv_bytes.decode("utf-8", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        rows_seen = 0
        col_samples: dict[str, list] = {col: [] for col in (reader.fieldnames or [])}
        for row in reader:
            rows_seen += 1
            for col, val in row.items():
                if col in col_samples and len(col_samples[col]) < 5 and val not in col_samples[col]:
                    col_samples[col].append(val)

        columns = {}
        for col, samples in col_samples.items():
            columns[col] = {
                "dtype":   _infer_dtype(samples),
                "samples": samples[:5],
            }

        return {"name": filename, "rows": rows_seen, "columns": columns}
    except Exception:
        return {"name": filename, "rows": 0, "columns": {}}


def _find_original_action(phase2_result: dict, column: str) -> str:
    for bucket in ("suppress", "hashing_with_salt", "charcloak", "sensitive",
                   "free_text_anonymization"):
        if column in phase2_result.get(bucket, []):
            return bucket
    for item in phase2_result.get("encrypt", []):
        if isinstance(item, dict) and column in item:
            return "encrypt"
    for item in phase2_result.get("masking", []):
        if isinstance(item, dict) and item.get("column") == column:
            return "masking"
    for item in phase2_result.get("tokenization", []):
        if isinstance(item, dict) and item.get("column") == column:
            return "tokenization"
    qi = phase2_result.get("quasi_identifiers", {})
    for cat in qi.get("categorical", []):
        if isinstance(cat, dict) and cat.get("column") == column:
            return "quasi_categorical"
    for num in qi.get("numerical", []):
        if isinstance(num, dict) and num.get("column") == column:
            return "quasi_numerical"
    return "unknown"


def _apply_overrides(phase2_result: dict, overrides: list) -> dict:
    import copy
    config = copy.deepcopy(phase2_result)

    for override in overrides:
        column     = override["column"]
        new_action = override["new_action"]

        # Remove column from every bucket
        for bucket in ("suppress", "hashing_with_salt", "charcloak", "sensitive",
                       "free_text_anonymization"):
            items = config.get(bucket, [])
            if column in items:
                items.remove(column)

        config["encrypt"] = [
            item for item in config.get("encrypt", [])
            if not (isinstance(item, dict) and column in item)
        ]
        config["masking"] = [
            item for item in config.get("masking", [])
            if not (isinstance(item, dict) and item.get("column") == column)
        ]
        config["tokenization"] = [
            item for item in config.get("tokenization", [])
            if not (isinstance(item, dict) and item.get("column") == column)
        ]
        qi = config.setdefault("quasi_identifiers", {"categorical": [], "numerical": []})
        qi["categorical"] = [
            c for c in qi.get("categorical", [])
            if not (isinstance(c, dict) and c.get("column") == column)
        ]
        qi["numerical"] = [
            n for n in qi.get("numerical", [])
            if not (isinstance(n, dict) and n.get("column") == column)
        ]

        # Place column in new bucket (simple string buckets only)
        if new_action in ("suppress", "hashing_with_salt", "charcloak", "sensitive",
                          "free_text_anonymization"):
            config.setdefault(new_action, []).append(column)

    return config


def _llm_error_detail(resp: requests.Response) -> str:
    try:
        return resp.json().get("description", "")
    except Exception:
        return ""


# ── Route registration ────────────────────────────────────────────────────────

def register_privacy_routes(app):

    # ── POST /privacy/scan ────────────────────────────────────────────────────
    @app.route("/privacy/scan", methods=["POST"])
    def privacy_scan():
        _purge_expired()

        # ── Resolve CSV source: file upload or dataset_url ───────────────────
        if "file" in request.files:
            f        = request.files["file"]
            filename = f.filename or "dataset.csv"
            if not filename.lower().endswith(".csv"):
                return jsonify({"error": "INVALID_FILE", "message": "Only CSV files are supported."}), 400
            head = f.read(SAMPLE_BYTES + 1)
            csv_bytes = _sample_csv(head[:SAMPLE_BYTES], truncated=len(head) > SAMPLE_BYTES)

        elif request.is_json and request.get_json(silent=True, force=True).get("dataset_url"):
            dataset_url = request.get_json(force=True)["dataset_url"].strip()
            filename    = dataset_url.rstrip("/").split("/")[-1] or "dataset.csv"
            if not filename.lower().endswith(".csv"):
                filename = "dataset.csv"
            # Fetched through net_guard, never with a bare requests.get: this is a
            # request made from inside the trust boundary to an address the caller
            # chose. Unguarded it reaches IMDS at 169.254.169.254 and hands out a
            # managed-identity token — and this host's identity can power fleet
            # VMs — as well as the enclaves themselves on the private network.
            try:
                head = net_guard.fetch(dataset_url, timeout=30, max_bytes=SAMPLE_BYTES + 1,
                                       truncate=True)
                csv_bytes = _sample_csv(head[:SAMPLE_BYTES], truncated=len(head) > SAMPLE_BYTES)
            except net_guard.BlockedURL as e:
                logging.warning("dataset_url rejected: %s", e)
                return jsonify({"error": "INVALID_FILE",
                                "message": f"That dataset URL is not permitted: {e}"}), 400
            except requests.exceptions.Timeout:
                return jsonify({"error": "INVALID_FILE", "message": "Timed out downloading dataset URL."}), 400
            except requests.exceptions.RequestException as e:
                logging.error("dataset_url download failed: %s", e)
                return jsonify({"error": "INVALID_FILE", "message": "Could not download dataset from the provided URL."}), 400

        else:
            return jsonify({"error": "INVALID_FILE", "message": "Provide a CSV file or a dataset_url."}), 400

        if not csv_bytes.strip():
            return jsonify({"error": "INVALID_FILE", "message": "The file is empty."}), 400

        try:
            resp = _post_to_llm(
                "/suggest-config",
                files={"file": (filename, csv_bytes, "text/csv")},
                timeout=_llm_timeout(),
            )
        except requests.exceptions.Timeout:
            logging.error("LLM /suggest-config phase1 timeout")
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Analysis service is unavailable. Try again shortly."}), 502
        except requests.exceptions.RequestException as e:
            logging.error("LLM /suggest-config phase1 error: %s", e)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Analysis service is unavailable. Try again shortly."}), 502

        if resp.status_code != 200:
            logging.error("LLM phase1 non-200 %s: %s", resp.status_code, _llm_error_detail(resp))
            return jsonify({"error": "SCAN_FAILED", "message": "Failed to analyse dataset."}), 500

        try:
            llm_result = resp.json()
        except Exception:
            return jsonify({"error": "SCAN_FAILED", "message": "Failed to analyse dataset."}), 500

        # Payload deliberately not logged: it carries column names and sampled
        # dataset content, and WARNING is always on in production.
        logging.debug("[SCAN] LLM response: %d keys", len(llm_result or {}))

        llm_result = _normalize_phase1(llm_result)

        row_count, column_count = _csv_counts(csv_bytes)
        session = _make_session(filename, csv_bytes,
                                owner_sub=_extract_username_from_request())
        session["phase1_result"]     = llm_result
        session["phase"]             = 1
        session["k"]                 = llm_result.get("k")
        session["suppression_limit"] = _to_fraction(llm_result.get("suppression_limit"))

        out = {
            "session_id":            session["session_id"],
            "phase":                 1,
            "filename":              filename,
            "row_count":             row_count,
            "column_count":          column_count,
            "individual_candidates": llm_result.get("individual_candidates", []),
            "composite_candidates":  llm_result.get("composite_candidates", []),
            "sensitive_parameters":  llm_result.get("sensitive_parameters", []),
            "context_insights":      llm_result.get("context_insights", []),
            "notes":                 llm_result.get("notes", []),
            "masking_params":        llm_result.get("masking_params") or {},
            "k":                     llm_result.get("k"),
            "suppression_limit":     _to_fraction(llm_result.get("suppression_limit")),
            "column_warnings":       llm_result.get("column_warnings") or [],
        }
        if "dataset_context" in llm_result:
            out["dataset_context"] = llm_result["dataset_context"]
        logging.debug("[SCAN] responding with %d candidates",
                      len((out or {}).get("individual_candidates", [])))

        # Record agent analysis in authVM history
        _conf_map = {"high": 0.95, "medium": 0.80, "low": 0.60}
        _fire_history("/p3dx/agent-history", {
            "username":        _extract_username_from_request() or "anonymous",
            "session_id":      session["session_id"],
            "dataset_name":    filename,
            "columns_scanned": [i["column"] for i in out["individual_candidates"] if i.get("column")],
            "suggestions": {
                i["column"]: {
                    "technique":  i.get("action", ""),
                    "confidence": _conf_map.get(i.get("confidence", "medium"), 0.80),
                }
                for i in out["individual_candidates"] if i.get("column")
            },
            "model_used":  os.getenv("OLLAMA_MODEL", "unknown"),
            "created_at":  _now().isoformat(),
        })

        return jsonify(out), 200


    # ── POST /privacy/suggest-config/nested ──────────────────────────────────
    @app.route("/privacy/suggest-config/nested", methods=["POST"])
    def privacy_suggest_nested():
        """Forward nested JSON to the LLM's /suggest-config/nested, unchanged.

        Unlike /privacy/scan this keeps no session: the LLM returns a finished
        SKALD nested_json config in one call, and there is no /suggest or /chat
        step to come back for. Holding the dataset here would only be a copy of
        someone's records with nothing to use it for.

        Errors keep the LLM service's {title, description} shape, and its
        description passes through as-is because it is written for the end user
        ("412 leaf paths exceeds the limit of 40…"). Only failures of this hop
        are worded here.
        """
        def fail(status: int, title: str, description: str):
            return jsonify({"title": title, "description": description}), status

        files = request.files.getlist("file")
        if not files:
            return fail(400, "Bad Request", "Attach one or more .json files as 'file'.")

        parts, total = [], 0
        for f in files:
            name = f.filename or "dataset.json"
            if not name.lower().endswith(".json"):
                return fail(400, "Bad Request", f"Only .json files are supported (got '{name}').")
            data = f.read(MAX_FILE_SIZE - total + 1)
            total += len(data)
            if total > MAX_FILE_SIZE:
                return fail(413, "Too Large",
                            f"The upload is over {MAX_FILE_SIZE // (1024 * 1024)}MB. "
                            "Send a representative sample of the records.")
            parts.append(("file", (name, data, "application/json")))

        form = {k: request.form[k] for k in _NESTED_FORM_FIELDS if k in request.form}
        inventory_only = form.get("inventory_only") in ("1", "true")
        is_async = form.get("async") in ("1", "true")
        # Both answer within seconds: the inventory never calls the model, and an
        # async run is queued on the LLM side and polled. Only a synchronous run
        # holds this thread for minutes, so only that needs a slot.
        needs_slot = not (inventory_only or is_async)

        # The inventory is sub-second, so it never needs a slot — and it is what
        # the UI shows while the user decides whether to start the long run.
        if needs_slot and not _nested_slots.acquire(blocking=False):
            return fail(429, "Busy",
                        "Other configuration suggestions are already running. "
                        "Try again in a few minutes.")
        try:
            resp = _post_to_llm(
                "/suggest-config/nested",
                files=parts,
                data=form,
                # An LLM service that predates async ignores the flag and runs
                # synchronously, so an async call still gets the long timeout.
                timeout=_llm_timeout() if inventory_only else _nested_timeout(),
            )
        except requests.exceptions.ConnectionError as e:
            # Before Timeout: ConnectTimeout is both, and a VM that is down must
            # not be reported as "too many fields".
            logging.error("LLM /suggest-config/nested unreachable: %s", e)
            return fail(503, "Unavailable",
                        "Privacy Assistant is not available currently. Please try again in a few minutes.")
        except requests.exceptions.Timeout:
            logging.error("LLM /suggest-config/nested timeout")
            return fail(504, "Timed Out",
                        "The suggestion took longer than the service allows. "
                        "Try again with fewer fields or a smaller sample.")
        except requests.exceptions.RequestException as e:
            logging.error("LLM /suggest-config/nested error: %s", e)
            return fail(503, "Unavailable", "Suggestions are unavailable right now.")
        finally:
            if needs_slot:
                _nested_slots.release()

        try:
            body = resp.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            # Flask's HTML 404 is what an LLM service without this endpoint
            # answers — the route was deployed here before it was there once.
            logging.error("LLM /suggest-config/nested non-JSON %s", resp.status_code)
            if resp.status_code == 404:
                return fail(503, "Unavailable",
                            "Nested JSON suggestions are not enabled on the analysis service yet.")
            return fail(502, "Error", "The analysis service returned an unreadable response.")

        if resp.status_code != 200:
            logging.error("LLM /suggest-config/nested non-200 %s: %s",
                          resp.status_code, body.get("description", ""))
        # Payload deliberately not logged: inventory example values are the
        # user's own records.
        if resp.status_code == 202 and isinstance(body.get("job_id"), str):
            with _nested_jobs_lock:
                if len(_nested_jobs) >= _NESTED_JOBS_MAX:
                    _nested_jobs.pop(next(iter(_nested_jobs)))
                _nested_jobs[body["job_id"]] = _extract_username_from_request()
        return jsonify(body), resp.status_code


    # ── GET /privacy/suggest-config/nested/jobs/<job_id> ─────────────────────
    @app.route("/privacy/suggest-config/nested/jobs/<job_id>", methods=["GET"])
    def privacy_suggest_nested_job(job_id):
        """Poll an async nested suggestion, for the caller who started it only.

        Unknown and someone-else's ids both answer 404, as sessions do: telling
        them apart would confirm the id exists.
        """
        not_found = (jsonify({"title": "Not Found",
                              "description": "That suggestion was not found. It may have expired; start it again."}),
                     404)
        with _nested_jobs_lock:
            if job_id not in _nested_jobs:
                return not_found
            owner = _nested_jobs[job_id]
        if owner != _extract_username_from_request():
            return not_found

        try:
            resp = _get_from_llm(f"/suggest-config/nested/jobs/{job_id}", timeout=_llm_timeout())
        except requests.exceptions.RequestException as e:
            logging.error("LLM nested job poll error: %s", e)
            return jsonify({"title": "Unavailable",
                            "description": "Suggestions are unavailable right now."}), 503
        try:
            body = resp.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            logging.error("LLM nested job poll non-JSON %s", resp.status_code)
            return jsonify({"title": "Error",
                            "description": "The analysis service returned an unreadable response."}), 502
        if resp.status_code == 404:
            # The LLM has expired it. Kept until then rather than dropped at the
            # first terminal poll, so a response lost on the way can be re-fetched.
            with _nested_jobs_lock:
                _nested_jobs.pop(job_id, None)
        return jsonify(body), resp.status_code


    # ── POST /privacy/suggest ─────────────────────────────────────────────────
    @app.route("/privacy/suggest", methods=["POST"])
    def privacy_suggest():
        body                   = request.get_json(silent=True) or {}
        session_id             = body.get("session_id")
        confirmed_identifiers  = body.get("confirmed_identifiers")

        if not session_id:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        session = _get_owned_session(session_id, _extract_username_from_request())
        if not session:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        if not session.get("phase1_result"):
            return jsonify({"error": "PHASE_ORDER", "message": "Run /scan before /suggest."}), 400

        if not isinstance(confirmed_identifiers, list):
            return jsonify({"error": "INVALID_BODY", "message": "confirmed_identifiers must be an array."}), 400

        csv_bytes = session["csv_bytes"]
        filename  = session["filename"]

        try:
            resp = _post_to_llm(
                "/suggest-config",
                files={"file": (filename, csv_bytes, "text/csv")},
                data={"confirmed_identifiers": json.dumps(confirmed_identifiers)},
                timeout=_llm_timeout(),
            )
        except requests.exceptions.Timeout:
            logging.error("LLM /suggest-config phase2 timeout")
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Suggestion service is unavailable."}), 502
        except requests.exceptions.RequestException as e:
            logging.error("LLM /suggest-config phase2 error: %s", e)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Suggestion service is unavailable."}), 502

        if resp.status_code != 200:
            logging.error("LLM phase2 non-200 %s: %s", resp.status_code, _llm_error_detail(resp))
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Suggestion service is unavailable."}), 502

        try:
            llm_result = resp.json()
        except Exception:
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Suggestion service is unavailable."}), 502

        logging.debug("[SUGGEST] LLM response: %d keys", len(llm_result or {}))

        session["phase2_result"]            = llm_result
        session["confirmed_identifiers"]    = confirmed_identifiers
        session["overrides"]                = []
        session["phase"]                    = 2
        masking_params = llm_result.get("masking_params") or {}
        masking        = _merge_masking_params(llm_result.get("masking") or [], masking_params)

        session["categorical_hierarchies"]  = llm_result.get("categorical_hierarchies") or []
        session["k"]                        = llm_result.get("k", session.get("k"))
        session["suppression_limit"]        = _to_fraction(
            llm_result.get("suppression_limit", session.get("suppression_limit"))
        )

        out = {
            "session_id":               session_id,
            "phase":                    2,
            "suppress":                 llm_result.get("suppress") or [],
            "hashing_with_salt":        llm_result.get("hashing_with_salt") or [],
            "encrypt":                  llm_result.get("encrypt") or [],
            "masking":                  masking,
            "masking_params":           masking_params,
            "tokenization":             llm_result.get("tokenization") or [],
            "charcloak":                llm_result.get("charcloak") or [],
            "free_text_anonymization":  llm_result.get("free_text_anonymization") or [],
            "key_identifier_techniques": llm_result.get("key_identifier_techniques") or {},
            "quasi_identifiers":        llm_result.get("quasi_identifiers") or {"categorical": [], "numerical": []},
            "categorical_hierarchies":  llm_result.get("categorical_hierarchies") or [],
            "sensitive":                llm_result.get("sensitive") or [],
            "conflict_warnings":        llm_result.get("conflict_warnings") or [],
            "derivative_columns":       llm_result.get("derivative_columns") or {},
            "review_needed":            llm_result.get("review_needed") or [],
            "notes":                    llm_result.get("notes") or [],
            "column_warnings":          llm_result.get("column_warnings") or [],
            "k":                        llm_result.get("k"),
            "suppression_limit":        _to_fraction(llm_result.get("suppression_limit")),
        }
        if "dataset_context" in llm_result:
            out["dataset_context"] = llm_result["dataset_context"]
        logging.debug("[SUGGEST] responding with %d keys", len(out or {}))

        # Build suggestions summary from all technique buckets
        _suggestions: dict = {}
        for col in (llm_result.get("suppress") or []):
            _suggestions[col] = {"technique": "suppress", "confidence": 0.95}
        for col in (llm_result.get("hashing_with_salt") or []):
            _suggestions[col] = {"technique": "hashing_with_salt", "confidence": 0.90}
        for col in (llm_result.get("charcloak") or []):
            _suggestions[col] = {"technique": "charcloak", "confidence": 0.85}
        for col in (llm_result.get("free_text_anonymization") or []):
            _suggestions[col] = {"technique": "free_text_anonymization", "confidence": 0.85}
        for item in (llm_result.get("masking") or []):
            if isinstance(item, dict) and item.get("column"):
                _suggestions[item["column"]] = {"technique": "masking", "confidence": 0.85}
        for item in (llm_result.get("tokenization") or []):
            if isinstance(item, dict) and item.get("column"):
                _suggestions[item["column"]] = {"technique": "tokenization", "confidence": 0.85}
        qi = llm_result.get("quasi_identifiers") or {}
        for item in (qi.get("categorical") or []):
            col = item["column"] if isinstance(item, dict) else item
            if col:
                _suggestions[col] = {"technique": "quasi_categorical", "confidence": 0.88}
        for item in (qi.get("numerical") or []):
            col = item["column"] if isinstance(item, dict) else item
            if col:
                _suggestions[col] = {"technique": "quasi_numerical", "confidence": 0.88}
        for col in (llm_result.get("sensitive") or []):
            _suggestions[col] = {"technique": "sensitive", "confidence": 0.99}

        _fire_history("/p3dx/agent-history", {
            "username":        _extract_username_from_request() or "anonymous",
            "session_id":      session_id,
            "dataset_name":    session["filename"],
            "columns_scanned": list(_suggestions.keys()),
            "suggestions":     _suggestions,
            "model_used":      os.getenv("OLLAMA_MODEL", "unknown"),
            "created_at":      _now().isoformat(),
        })

        return jsonify(out), 200


    # ── POST /privacy/chat ────────────────────────────────────────────────────
    @app.route("/privacy/chat", methods=["POST"])
    def privacy_chat():
        body       = request.get_json(silent=True) or {}
        session_id = body.get("session_id")
        message    = (body.get("message") or "").strip()

        if not message:
            return jsonify({"error": "MISSING_MESSAGE", "message": "'message' field is required."}), 400

        session = (_get_owned_session(session_id, _extract_username_from_request())
                   if session_id else None)

        # No session: a general privacy question with no dataset loaded.
        #
        # The chat panel is mounted globally and is meant to answer "what is
        # k-anonymity?" or "what does the TEE actually see?" before any dataset
        # is scanned. With no scan there is no session, so the UI sends a
        # client-generated id we do not know. Forwarding message-only — the LLM
        # guards each optional field (`if context:` / `if dataset_profile:` /
        # `if history:`) and returns a correct general answer — is the intended
        # use, not an error. This exemption is chat-only: /scan, /suggest and
        # /build-hierarchies genuinely need a dataset and keep their 404.
        #
        # No history is recorded here: there is no session to attach a turn to,
        # and `_fire_history` keys on a real session_id.
        if not session:
            llm_result, err = _call_chat_llm({"message": message})
            if err:
                return err
            return jsonify({
                "response":  llm_result.get("response", ""),
                "followups": llm_result.get("followups", []),
                "updates":   llm_result.get("updates"),
            }), 200

        context         = session.get("phase2_result") or session.get("phase1_result")
        history         = session.get("chat_history", [])[-CHAT_LLM_WINDOW:]
        dataset_profile = _build_dataset_profile(session["csv_bytes"], session["filename"])

        llm_result, err = _call_chat_llm({
            "message":        message,
            "dataset_profile": dataset_profile,
            "context":        context,
            "history":        history,
        })
        if err:
            return err

        # Append turn to rolling history
        chat_history = session.get("chat_history", [])
        chat_history.append({"role": "user",      "content": message})
        chat_history.append({"role": "assistant", "content": llm_result.get("response", "")})
        session["chat_history"] = chat_history[-MAX_CHAT_HISTORY:]

        # Apply config updates from LLM
        updates = llm_result.get("updates")
        if updates and isinstance(updates, list) and session.get("phase2_result"):
            for update in updates:
                column     = update.get("column")
                new_action = update.get("new_action")
                if column and new_action:
                    session["overrides"].append({
                        "column":          column,
                        "original_action": _find_original_action(session["phase2_result"], column),
                        "new_action":      new_action,
                        "reason":          update.get("reason", ""),
                        "applied_at":      _now().isoformat(),
                    })

        _chat_username = _extract_username_from_request() or "anonymous"
        _fire_history("/p3dx/chat-history", {
            "username":   _chat_username,
            "session_id": session_id,
            "role":       "user",
            "message":    message,
            "created_at": _now().isoformat(),
        })
        _fire_history("/p3dx/chat-history", {
            "username":   _chat_username,
            "session_id": session_id,
            "role":       "assistant",
            "message":    llm_result.get("response", ""),
            "created_at": _now().isoformat(),
        })

        return jsonify({
            "response":  llm_result.get("response", ""),
            "followups": llm_result.get("followups", []),
            "updates":   updates,
        }), 200


    # ── POST /privacy/build-hierarchies ──────────────────────────────────────
    @app.route("/privacy/build-hierarchies", methods=["POST"])
    def privacy_build_hierarchies():
        """Build hierarchies for all categorical QI columns in one LLM call."""
        body       = request.get_json(silent=True) or {}
        session_id = body.get("session_id")

        if not session_id:
            return jsonify({"error": "INVALID_BODY", "message": "session_id is required."}), 400

        session = _get_owned_session(session_id, _extract_username_from_request())
        if not session:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        result = session.get("phase2_result") or session.get("phase1_result") or {}
        cat_columns = result.get("quasi_identifiers", {}).get("categorical", [])
        if not cat_columns:
            return jsonify({"session_id": session_id, "hierarchies": [], "skipped": []}), 200

        columns_payload = []
        skipped = []
        for col in cat_columns:
            values = _get_unique_column_values(session["csv_bytes"], col)
            if values is None:
                skipped.append(col)
            else:
                columns_payload.append({"column": col, "values": values})

        if not columns_payload:
            return jsonify({"session_id": session_id, "hierarchies": [], "skipped": skipped}), 200

        try:
            resp = _post_to_llm(
                "/build-hierarchy",
                json={"columns": columns_payload},
                timeout=_llm_timeout(),
            )
        except requests.exceptions.Timeout:
            logging.error("LLM /build-hierarchy timeout")
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service timed out. Retry or skip."}), 503
        except requests.exceptions.RequestException as e:
            logging.error("LLM /build-hierarchy error: %s", e)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service is unavailable. Retry or skip."}), 503

        if resp.status_code == 503:
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Ollama is not running. Retry or skip hierarchy generation."}), 503
        if resp.status_code != 200:
            logging.error("LLM /build-hierarchy non-200 %s", resp.status_code)
            return jsonify({"error": "BUILD_FAILED", "message": "Failed to build hierarchies."}), 500

        try:
            llm_result = resp.json()
        except Exception:
            return jsonify({"error": "BUILD_FAILED", "message": "Invalid response from hierarchy service."}), 500

        new_hierarchies = llm_result.get("hierarchies", [])
        existing = {h["column"]: h for h in session.get("categorical_hierarchies", [])}
        for h in new_hierarchies:
            existing[h["column"]] = h
        session["categorical_hierarchies"] = list(existing.values())

        return jsonify({
            "session_id":  session_id,
            "hierarchies": new_hierarchies,
            "skipped":     skipped,
        }), 200


    # ── POST /privacy/refine ──────────────────────────────────────────────────
    @app.route("/privacy/refine", methods=["POST"])
    def privacy_refine():
        """Re-build hierarchy for a single column with full unique values (coverage: partial → complete)."""
        body       = request.get_json(silent=True) or {}
        session_id = body.get("session_id")
        column     = (body.get("column") or "").strip()

        if not session_id or not column:
            return jsonify({"error": "INVALID_BODY", "message": "session_id and column are required."}), 400

        session = _get_owned_session(session_id, _extract_username_from_request())
        if not session:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        unique_values = _get_unique_column_values(session["csv_bytes"], column)
        if unique_values is None:
            return jsonify({"error": "COLUMN_NOT_FOUND", "message": f"Column '{column}' not found in dataset."}), 400

        try:
            resp = _post_to_llm(
                "/build-hierarchy",
                json={"columns": [{"column": column, "values": unique_values}]},
                timeout=_llm_timeout(),
            )
        except requests.exceptions.Timeout:
            logging.error("LLM /build-hierarchy timeout for column %s", column)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service timed out. Retry or skip."}), 503
        except requests.exceptions.RequestException as e:
            logging.error("LLM /build-hierarchy error: %s", e)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service is unavailable. Retry or skip."}), 503

        if resp.status_code == 503:
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Ollama is not running. Retry or skip hierarchy generation."}), 503
        if resp.status_code != 200:
            logging.error("LLM /build-hierarchy non-200 %s for column %s", resp.status_code, column)
            return jsonify({"error": "REFINE_FAILED", "message": "Failed to build hierarchy."}), 500

        try:
            llm_result = resp.json()
        except Exception:
            return jsonify({"error": "REFINE_FAILED", "message": "Invalid response from hierarchy service."}), 500

        new_hierarchy = (llm_result.get("hierarchies") or [{}])[0]

        existing = {h["column"]: h for h in session.get("categorical_hierarchies", [])}
        existing[column] = new_hierarchy
        session["categorical_hierarchies"] = list(existing.values())

        return jsonify({
            "session_id": session_id,
            "column":     column,
            "hierarchy":  new_hierarchy,
        }), 200


    # ── GET /privacy/session/<session_id> ─────────────────────────────────────
    @app.route("/privacy/session/<session_id>", methods=["GET"])
    def privacy_session(session_id):
        # Owner-scoped: a session carries the raw uploaded CSV and the derived
        # config, so an unguarded id is a bearer token for another user's data.
        session = _get_owned_session(session_id, _extract_username_from_request())
        if not session:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        return jsonify({
            "session_id":            session["session_id"],
            "phase":                 session["phase"],
            "filename":              session["filename"],
            "created_at":            session["created_at"],
            "phase1_result":         session.get("phase1_result"),
            "phase2_result":         session.get("phase2_result"),
            "confirmed_identifiers": session.get("confirmed_identifiers"),
            "overrides":             session.get("overrides", []),
            "chat_history":          session.get("chat_history", []),
        }), 200


    # ── GET /privacy/config/<session_id> ──────────────────────────────────────
    @app.route("/privacy/config/<session_id>", methods=["GET"])
    def privacy_config(session_id):
        session = _get_owned_session(session_id, _extract_username_from_request())
        if not session:
            return jsonify({"error": "SESSION_NOT_FOUND", "message": "Session not found or expired."}), 404

        phase2_result = session.get("phase2_result")
        if not phase2_result:
            return jsonify({"error": "PHASE_INCOMPLETE", "message": "Technique suggestion has not been run yet."}), 400

        final_config = _apply_overrides(phase2_result, session.get("overrides", []))

        # Session-level hierarchies take precedence (may have been refined).
        # Normalize from LLM array format to the flat dict the Rust engine expects.
        hierarchies = session.get("categorical_hierarchies", [])
        if hierarchies:
            final_config["categorical_hierarchies"] = normalize_hierarchies(hierarchies)

        # Inject auto-suggested k and suppression_limit (user may have overridden in UI)
        if session.get("k") is not None:
            final_config.setdefault("k", session["k"])
        if session.get("suppression_limit") is not None:
            final_config.setdefault("suppression_limit", session["suppression_limit"])

        out_filename = session.get("filename", "dataset").removesuffix(".csv")

        return Response(
            response=json.dumps(final_config, indent=2),
            status=200,
            mimetype="application/json",
            headers={"Content-Disposition": f'attachment; filename="privacy-config-{out_filename}.json"'},
        )
