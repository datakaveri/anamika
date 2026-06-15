import json
import logging
import os
from typing import List, Optional

import requests
from flask import Flask, jsonify, request
from flask_cors import CORS

from services.config_suggester import build_config_suggestion, build_key_identifier_scan
from services.profiler import profile_csv_bytes

app = Flask(__name__)
CORS(app)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB hard limit
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def _get_csv_bytes() -> bytes:
    file = request.files.get("file") or request.files.get("dataset")
    if file:
        filename = file.filename or ""
        if not filename.lower().endswith(".csv"):
            raise ValueError("Only CSV files are supported.")
        return file.read()

    body = request.get_json(force=True, silent=True) or {}

    dataset_url = body.get("dataset_url")
    if dataset_url:
        if not str(dataset_url).lower().endswith(".csv"):
            raise ValueError("Only CSV files are supported.")
        resp = requests.get(dataset_url, timeout=30)
        resp.raise_for_status()
        return resp.content

    dataset_path = body.get("dataset_path")
    if dataset_path:
        if not str(dataset_path).lower().endswith(".csv"):
            raise ValueError("Only CSV files are supported.")
        with open(dataset_path, "rb") as f:
            return f.read()

    raise ValueError("No dataset provided. Send a CSV file, dataset_url, or dataset_path.")


def _get_confirmed_identifiers() -> Optional[List[str]]:
    """
    Extract confirmed_identifiers from:
      - JSON body:    {"confirmed_identifiers": ["col1", "col2"], ...}
      - Multipart:    confirmed_identifiers=["col1","col2"]  (JSON array string)
    Returns None when the field is absent (→ Phase 1).
    """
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


@app.post("/suggest-config")
def suggest_config():
    req_id = request.headers.get("X-Request-ID", "-")
    try:
        csv_bytes = _get_csv_bytes()
        profile = profile_csv_bytes(csv_bytes)
        logger.info("[%s] Profiled %d columns, %d rows", req_id, len(profile.columns), profile.row_count)

        confirmed = _get_confirmed_identifiers()

        if confirmed is None:
            # ── Phase 1: key identifier scan ──────────────────────────────
            logger.info("[%s] Phase 1 — key identifier scan", req_id)
            scan = build_key_identifier_scan(profile)
            return jsonify(scan.to_dict()), 200
        else:
            # ── Phase 2: technique suggestion ─────────────────────────────
            logger.info("[%s] Phase 2 — technique suggestion for %d confirmed identifier(s)",
                        req_id, len(confirmed))
            suggestion = build_config_suggestion(profile, confirmed_identifiers=confirmed)
            return jsonify(suggestion.to_dict()), 200

    except Exception as exc:
        logger.error("[%s] Error: %s", req_id, exc)
        return jsonify({"title": "Error", "description": str(exc)}), 500


@app.errorhandler(413)
def request_too_large(_):
    return jsonify({"title": "Error", "description": "File too large. Maximum size is 10 MB."}), 413


@app.get("/suggest-config/health")
def health():
    model_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "classifier.pkl")
    classifier_ready = os.path.exists(model_path)
    return jsonify({
        "status": "ok",
        "classifier": "local-sklearn" if classifier_ready else "unavailable",
        "note": "rules+local-classifier" if classifier_ready else "rules-only (run train_classifier.py)",
        "phases": ["key_identifier_scan (Phase 1)", "technique_suggestion (Phase 2)"],
    }), 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
