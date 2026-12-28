"""Anamika main server for one machine: takes the upload, runs SKALD, returns the file.

It replaces the middleware and the TEE manager when a customer runs Anamika on
their own server. There is NO attestation here: whoever runs this machine can
read the data, so never describe this setup as a TEE or as confidential computing.

The job, upload and assistant routes are the middleware's own files, copied into
the image unchanged (see Dockerfile), so the website talks to this server exactly
as it does to the fleet.
"""
from __future__ import annotations

import html
import logging
import os
import re

from flask import Flask, Response, jsonify, redirect, request, send_file

# Read by the reused modules when they are imported, so set before the imports.
DATA_ROOT = os.environ.setdefault("DATA_ROOT", "/var/lib/anamika")
os.environ.setdefault("JOB_DB_PATH", os.path.join(DATA_ROOT, "jobs.db"))
os.environ.setdefault("JOB_SPOOL_ROOT", os.path.join(DATA_ROOT, "spool"))
os.environ.setdefault("UPLOAD_MAX_CHUNKS", "40")
os.environ.setdefault("UPLOAD_MAX_BYTES_CSV", str(2560 * 1024 * 1024))
os.environ.setdefault("UPLOAD_MAX_BYTES_JSON", str(1024 * 1024 * 1024))
# The middleware's built-in assistant addresses are OUR machines. Dataset samples
# go to that address, so here it must be the customer's assistant and nothing else.
_assistant = os.environ.get("LLM_SERVICE_URL", "http://assistant:5000")
os.environ["LLM_SERVICE_URL"] = os.environ["LLM_SERVICE_URL_FALLBACK"] = _assistant
os.environ["HISTORY_API_KEY"] = ""          # turns off the calls to our history service

import requests  # noqa: E402

import auth  # noqa: E402
import runner  # noqa: E402
from jobs import store, spool  # noqa: E402
from routes import privacy  # noqa: E402
from routes.jobs import register_job_routes  # noqa: E402

FORMATS = set(runner.EXTENSION)

LOGIN_PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in - Anamika</title><style>
body{font:16px system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6f8;color:#1c2430}
form{background:#fff;border:1px solid #d9dde3;border-radius:6px;padding:32px;width:min(340px,86vw)}
h1{font-size:22px;margin:0 0 20px}label{display:block;margin:14px 0 6px;font-size:14px}
input{box-sizing:border-box;width:100%;padding:10px;font:inherit;border:1px solid #aab2bd;border-radius:4px}
button{margin-top:22px;width:100%;padding:11px;font:inherit;border:0;border-radius:4px;background:#1f4e8c;color:#fff;cursor:pointer}
p{color:#a32020;font-size:14px;margin:0}</style>
<form method="post"><h1>Sign in to Anamika</h1>__ERROR__
<label for="u">Username</label><input id="u" name="username" autocomplete="username" required autofocus>
<label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required>
<button>Sign in</button></form></html>"""


def _err(title: str, description: str, code: int):
    return jsonify({"title": title, "description": description}), code


def create_app(start_runner: bool = True) -> Flask:
    os.makedirs(DATA_ROOT, mode=0o700, exist_ok=True)
    spool.ensure_root()
    store.init_db()
    key = runner.load_or_create_key()
    identity = runner.public_identity(key)
    app = Flask(__name__)
    app.runner = runner.Runner(key)

    @app.before_request
    def gate():
        """Everything needs a signed-in account except the sign-in page, the key and the health check."""
        if request.path in ("/health", "/server-key", "/login"):
            return None
        if auth.current_sub() is None:
            return _err("Unauthorized", "Please sign in again.", 401)
        if request.path == "/jobs" and request.method == "POST":
            body = request.get_json(silent=True) or {}
            if body.get("application") != "skald" or body.get("ingest_mode") != "upload" \
                    or str(body.get("format", "")).lower() not in FORMATS \
                    or str(body.get("filename", "")).lower().endswith(".tar"):
                return _err("Not available on this server",
                            "This server anonymises one uploaded CSV, JSON or Excel table at a time.", 400)
            if not body.get("output_wrapped_key"):
                return _err("Invalid body", "output_wrapped_key is required.", 400)
        if request.is_json and request.path == "/privacy/scan" and "file" not in request.files:
            return _err("Not available on this server", "Upload a file: cloud addresses are not read here.", 400)
        return None

    register_job_routes(app, app.runner)
    privacy.register_privacy_routes(app)

    @app.get("/health")
    def health():
        return jsonify({"status": "ok"})

    @app.get("/server-key")
    def server_key():
        return jsonify(identity)

    @app.route("/login", methods=["GET", "POST"])
    def login():
        def page(message: str = "", code: int = 200):
            body = LOGIN_PAGE.replace("__ERROR__", f'<p role="alert">{html.escape(message)}</p>' if message else "")
            return Response(body, code, content_type="text/html; charset=utf-8", headers={
                "Cache-Control": "no-store", "X-Frame-Options": "DENY",
                "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"})
        if request.method == "GET":
            return page()
        username = (request.form.get("username") or "").strip()
        if auth.too_many_failures(username):
            return page("Too many attempts. Wait five minutes and try again.", 429)
        token = auth.sign_in(username, request.form.get("password") or "")
        if token is None:
            return page("Wrong username or password.", 401)
        # Same hand-over as the usual sign-in: the website reads the token from the
        # fragment, which browsers do not send to any server.
        return redirect(f"/#access_token={token}", 303)

    @app.get("/enclave/status")
    def latest_status():
        found = store.latest_result_for_owner(auth.current_sub())
        return jsonify(found) if found else _err("Not found", "No finished run yet.", 404)

    @app.get("/enclave/output/download")
    def download():
        m = re.fullmatch(r"local://outputs/([0-9a-f-]{36})\.enc", request.args.get("url", ""))
        job = store.get_job(m.group(1)) if m else None
        if job is None or job["owner_sub"] != auth.current_sub():
            return _err("Not found", "No such result.", 404)
        path = runner.output_path_for(job["job_id"])
        if not os.path.isfile(path):
            return _err("Expired", "This result has been deleted. Results are kept for a limited time; run it again.", 410)
        return send_file(path, mimetype="application/octet-stream", as_attachment=True, download_name=os.path.basename(path))

    @app.post("/build-hierarchy")
    def build_hierarchy():
        body = request.get_json(silent=True) or {}
        session = privacy.get_session(body.get("session_id"), auth.current_sub()) if body.get("session_id") else None
        columns, skipped = [], []
        for col in body.get("columns", []):
            name = col if isinstance(col, str) else (col.get("column") or "")
            values = col.get("values") if isinstance(col, dict) else None
            if not values and session:
                values = privacy._get_unique_column_values(session["csv_bytes"], name)
            if values:
                columns.append({"column": name, "values": values})
            else:
                skipped.append(name)
        if not columns:
            return jsonify({"hierarchies": [], "skipped": skipped})
        unavailable = jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service is unavailable. Retry or skip."}), 503
        try:
            resp = privacy._post_to_llm("/build-hierarchy", json={"columns": columns}, timeout=privacy._llm_timeout())
            if resp.status_code != 200:
                return unavailable
            data = resp.json()
        except (requests.exceptions.RequestException, ValueError):
            return unavailable
        # Same contract as the middleware's route: drop empty entries, keep the session in step.
        built = [h for h in (data.get("hierarchies") or []) if h.get("column") and h.get("hierarchy")]
        if session is not None:
            merged = {h["column"]: h for h in session.get("categorical_hierarchies", [])}
            merged.update({h["column"]: h for h in built})
            session["categorical_hierarchies"] = list(merged.values())
        return jsonify({"hierarchies": built, "skipped": skipped})

    if start_runner:
        app.runner.start()
    return app


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
