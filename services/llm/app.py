import logging
import os

import requests
from flask import Flask, jsonify, request
from flask_cors import CORS

from services.config_suggester import build_config_suggestion
from services.profiler import profile_csv_bytes

app = Flask(__name__)
CORS(app)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB hard limit
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def _get_csv_bytes() -> bytes:
    # multipart file upload
    file = request.files.get("file") or request.files.get("dataset")
    if file:
        filename = file.filename or ""
        if not filename.lower().endswith(".csv"):
            raise ValueError("Only CSV files are supported.")
        return file.read()

    # JSON body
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


@app.post("/suggest-config")
def suggest_config():
    req_id = request.headers.get("X-Request-ID", "-")
    try:
        csv_bytes = _get_csv_bytes()
        profile = profile_csv_bytes(csv_bytes)
        logger.info("[%s] Profiled %d columns, %d rows", req_id, len(profile.columns), profile.row_count)
        suggestion = build_config_suggestion(profile)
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
        "note": "rules+local-classifier" if classifier_ready else "rules-only (run train_classifier.py)"
    }), 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
