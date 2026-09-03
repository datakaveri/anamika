import json
import logging
import os
from typing import List, Optional

from flask import Flask, jsonify, request
from flask_cors import CORS

from services.config_suggester import build_config_suggestion, build_key_identifier_scan
from services.profiler import profile_csv_bytes

app = Flask(__name__)

# Restrict CORS origins in production via ALLOWED_ORIGINS env var (comma-separated).
# Falls back to "*" if unset so dev/test still works — set the env var in production.
_allowed_origins = os.environ.get("ALLOWED_ORIGINS", "*")
CORS(app, origins=_allowed_origins if _allowed_origins != "*" else "*")

app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB hard limit
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def _get_csv_bytes() -> bytes:
    """Accept only direct file uploads. URL/path loading removed (SSRF / path-traversal risk)."""
    file = request.files.get("file") or request.files.get("dataset")
    if file:
        filename = file.filename or ""
        if not filename.lower().endswith(".csv"):
            raise ValueError("Only CSV files are supported.")
        return file.read()

    raise ValueError(
        "No dataset provided. Send a CSV file as multipart field 'file' or 'dataset'."
    )


def _get_confirmed_identifiers() -> Optional[List[str]]:
    body = request.get_json(force=True, silent=True) or {}
    if "confirmed_identifiers" in body:
        val = body["confirmed_identifiers"]
        return val if isinstance(val, list) else None

    raw = request.form.get("confirmed_identifiers")
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return parsed
        except (json.JSONDecodeError, ValueError):
            pass

    return None


# ─── Main pipeline endpoint ────────────────────────────────────────────────────

@app.post("/suggest-config")
def suggest_config():
    req_id = request.headers.get("X-Request-ID", "-")
    try:
        csv_bytes = _get_csv_bytes()
        profile = profile_csv_bytes(csv_bytes)
        logger.info("[%s] Profiled %d columns, %d rows", req_id, len(profile.columns), profile.row_count)

        confirmed = _get_confirmed_identifiers()

        if confirmed is None:
            logger.info("[%s] Phase 1 — key identifier scan", req_id)
            scan = build_key_identifier_scan(profile)
            return jsonify(scan.to_dict()), 200
        else:
            logger.info("[%s] Phase 2 — technique suggestion for %d confirmed identifier(s)",
                        req_id, len(confirmed))
            suggestion = build_config_suggestion(profile, confirmed_identifiers=confirmed)
            return jsonify(suggestion.to_dict()), 200

    except ValueError as exc:
        return jsonify({"title": "Bad Request", "description": str(exc)}), 400
    except Exception as exc:
        logger.error("[%s] Error: %s", req_id, exc, exc_info=True)
        return jsonify({"title": "Error", "description": "An internal error occurred."}), 500


# ─── Chatbot endpoint ──────────────────────────────────────────────────────────

@app.post("/chat")
def chat():
    """
    Conversational interface for user intervention.

    Body (JSON):
        message   — required: user's question or correction
        context   — optional: Phase 1 / Phase 2 scan result to inject as context
        history   — optional: prior turns [{"role": "user"|"assistant", "content": "..."}]
        model     — optional: override Ollama model for this request

    Response:
        {"response": "...", "updates": [...] | null}

    'updates' is non-null when the LLM suggests a classification change.
    The middleware should apply updates to its session state and re-confirm with the user.
    """
    from services.ollama_classifier import chat as ollama_chat, is_available

    if not is_available():
        return jsonify({
            "response": "The analysis model (Ollama) is not running on this server.",
            "updates": None,
        }), 503

    body = request.get_json(force=True, silent=True) or {}
    user_message = (body.get("message") or "").strip()
    if not user_message:
        return jsonify({"title": "Bad Request", "description": "'message' field is required."}), 400

    context         = body.get("context")          # Phase 1 / Phase 2 result dict
    dataset_profile = body.get("dataset_profile")  # {name, rows, columns:{col:{dtype,samples}}}
    history         = body.get("history")           # prior conversation turns
    model           = body.get("model")             # optional per-request model override

    result = ollama_chat(
        user_message,
        context=context,
        dataset_profile=dataset_profile,
        history=history,
        model=model,
    )
    return jsonify(result), 200


# ─── Hierarchy builder ─────────────────────────────────────────────────────────

@app.post("/build-hierarchy")
def build_hierarchy():
    """
    Build (or refine) k-anonymity generalisation hierarchies for categorical columns.

    Use when sample data was insufficient — pass all unique values from the actual
    column to get complete coverage for partial hierarchies.

    Body (JSON):
        {
          "columns": [
            {"column": "profession", "values": ["Doctor", "Nurse", "Engineer", ...]},
            {"column": "blood_group", "values": ["A+", "B-", "O+"]}
          ]
        }

    Response:
        {"hierarchies": [{column, coverage, max_levels, hierarchy}, ...]}
    """
    from services.ollama_classifier import build_categorical_hierarchies, is_available

    if not is_available():
        return jsonify({"title": "Unavailable", "description": "LLM backend is not running."}), 503

    body = request.get_json(force=True, silent=True) or {}
    columns = body.get("columns", [])

    if not columns or not isinstance(columns, list):
        return jsonify({"title": "Bad Request", "description": "'columns' list is required."}), 400

    normalised = []
    for item in columns:
        col = (item.get("column") or "").strip()
        if not col:
            continue
        vals = item.get("values") or item.get("samples") or []
        normalised.append({"column": col, "samples": list(vals)[:200]})

    if not normalised:
        return jsonify({"title": "Bad Request", "description": "No valid column entries found."}), 400

    try:
        # Process in batches of 3 to avoid LLM timeouts on large column sets
        BATCH = 3
        all_hierarchies = []
        for i in range(0, len(normalised), BATCH):
            batch = normalised[i:i + BATCH]
            results = build_categorical_hierarchies(batch)
            all_hierarchies.extend(results)

        return jsonify({"hierarchies": all_hierarchies}), 200
    except Exception as exc:
        logger.error("build_hierarchy error: %s", exc, exc_info=True)
        return jsonify({"title": "Error", "description": "An internal error occurred."}), 500


# ─── Health ────────────────────────────────────────────────────────────────────

@app.get("/suggest-config/health")
def health():
    from services.ollama_classifier import is_available as ollama_up

    model_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "classifier.pkl")
    sklearn_ready = os.path.exists(model_path)
    ollama_ready  = ollama_up()

    active = "ollama" if ollama_ready else ("sklearn" if sklearn_ready else "rules-only")

    return jsonify({
        "status": "ok",
        "classifiers": {
            "ollama": {
                "available": ollama_ready,
                "model": os.environ.get("OLLAMA_MODEL", "qwen3:8b"),
                "url":   os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434"),
            },
            "sklearn": {
                "available": sklearn_ready,
                "note": "Run train_classifier.py to build" if not sklearn_ready else None,
            },
        },
        "active_classifier": active,
        "chat_available": ollama_ready,
        "phases": ["key_identifier_scan (Phase 1)", "technique_suggestion (Phase 2)"],
    }), 200


# ─── Error handlers ────────────────────────────────────────────────────────────

@app.errorhandler(413)
def request_too_large(_):
    return jsonify({"title": "Error", "description": "File too large. Maximum size is 10 MB."}), 413


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
