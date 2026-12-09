from flask import Flask, request, jsonify, Response
import requests
import os
import json
import logging
import time
from datetime import datetime, timezone
from flask_cors import CORS
import auth
from azure_helpers import fetch_keyvault_secret, get_blob_stream, is_allowed_output_blob
from routes.privacy import register_privacy_routes, get_session, normalize_hierarchies, _get_unique_column_values, _llm_url, _llm_url_fallback, _llm_timeout, _fire_history, _auth_api_key
from routes.upload import register_upload_routes

app = Flask(__name__)

CORS(
    app,
    resources={
        r"/*": {
            "origins": [
                "http://localhost:5173",
                "https://spider.p3dx.iudx.org.in",
                "https://anamika.iudx.org.in",
                # Staging UI for the Anamika compute flow (static site in RG Anonymisation).
                "https://stanamikauidev.z29.web.core.windows.net"
            ],
            "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
            # X-Chunk-Plaintext-SHA256 is as required as X-Chunk-SHA256 — the
            # upload path rejects a chunk without it — but it was added to the
            # protocol and not to this list, so every browser upload died in
            # preflight with a CORS error that named the header and nothing else.
            # A non-browser client (curl, the e2e script) sails past preflight
            # entirely, which is why this survived until someone uploaded from a
            # real page.
            "allow_headers": [
                "Content-Type",
                "Authorization",
                "X-Requested-With",
                "X-Chunk-SHA256",
                "X-Chunk-Plaintext-SHA256",
            ],
            "expose_headers": ["Content-Type", "Authorization", "Content-Disposition"],
            "supports_credentials": True,
            "max_age": 3600
        }
    },
    supports_credentials=True
)

logging.basicConfig(level=logging.WARNING)

register_privacy_routes(app)

def load_stuff():
    config_path = os.path.join(os.path.dirname(__file__), "DPconfig.json")
    with open(config_path, "r") as f:
        config = json.load(f)

    try:
        return (
            config["remote_enclave_manager"]["base_url"],
            config["maa_url"],
            config.get("compose_urls", {}),
            config["azure_keyvault"],
            config["azure_imds"],
        )
    except KeyError as e:
        raise RuntimeError(f"Missing required config field: {e}")


ENCLAVE_131_BASE, MAA_URL, COMPOSE_URLS, KEYVAULT_CONFIG, IMDS_CONFIG = load_stuff()

register_upload_routes(app, ENCLAVE_131_BASE)

def _get_username_from_jwt() -> str | None:
    """The caller's identity, via the one decoder that honours JWT_VERIFY.

    Was a third hand-rolled copy of the same `sub or username or email` chain,
    decoding without a signature check and never consulting JWT_VERIFY. This
    value picks which enclave a legacy route is proxied to and scopes the
    privacy session whose hierarchies and k are injected into the pipeline
    payload, so an unverified identity here steers another user's run.

    Identical behaviour while JWT_VERIFY=0; the difference appears the day
    signature checking is switched on.
    """
    return auth.current_sub()


def _enclave_base_for_caller():
    """Base URL of the enclave running THIS caller's job, or the configured one.

    `ENCLAVE_131_BASE` is a single hardcoded address from the days when there was
    one enclave. In a fleet it is wrong twice over:

      * the named node is deallocated whenever it is idle, so proxying to it
        returns a 30-second connect timeout and a "Broker Error" 502; and
      * worse, when it *is* up but running someone else's job, it answers about
        that job — silently wrong status rather than an error.

    Both were masked until recently by a scheduler bug that left the whole fleet
    powered on, which kept the hardcoded node alive and, by luck, usually the one
    running the caller's job.

    Resolving through the caller's own job fixes both: the answer comes from the
    machine actually executing their work, or not at all.
    """
    sub = _get_username_from_jwt()
    if not sub:
        return ENCLAVE_131_BASE, None

    try:
        from jobs import model, store

        # Two passes, and the second one matters more than it looks.
        #
        # A job in HOLDS_TEE is unambiguous — that enclave is running it now. But
        # the page fetches its output *on COMPLETED*, by which point the job holds
        # nothing, and falling through to the configured address returns whatever
        # unrelated run last touched that machine. That is how a DICOM job came
        # back with a k-anon status carrying no outputs.dicom at all: right shape,
        # wrong run.
        #
        # `jobs.tee_id` survives completion, so the finished job still knows which
        # enclave produced its result. Reading from there is correct until that
        # enclave is deallocated and its status.json goes with it — the residual
        # gap that wants the completion callback to carry the payload.
        recent = store.list_jobs(sub, limit=10)
        for job in recent:
            if job["state"] in model.HOLDS_TEE and job["tee_id"]:
                tee = store.get_tee(job["tee_id"])
                if tee and tee["base_url"]:
                    return tee["base_url"], job["tee_id"]

        for job in recent:
            if job["tee_id"]:
                tee = store.get_tee(job["tee_id"])
                if tee and tee["base_url"]:
                    return tee["base_url"], job["tee_id"]
    except Exception as e:
        # Never fail the proxy over a lookup problem — fall back to the
        # configured address, which is what this did unconditionally before.
        logging.warning("could not resolve the caller's enclave: %s", e)

    return ENCLAVE_131_BASE, None


def forward_request(method, path):
    base, tee_id = _enclave_base_for_caller()
    url = f"{base}{path}"
    payload = request.get_json(silent=True) or {}
    logging.warning("FORWARD → %s %s via %s", method, path, tee_id or "configured base")

    # (connect, read). A 3-second connect ceiling matters because the common
    # failure here is a deallocated enclave, which does not refuse the connection
    # — it black-holes it. At the old flat 30s every poll from a page that polls
    # on a timer stacked up a half-minute hang before reporting the same error.
    timeouts = (3, 30)

    try:
        if method == "GET":
            resp = requests.get(url, params=request.args, timeout=timeouts)

        elif method == "POST":
            resp = requests.post(
                url,
                json=payload,
                headers={"Content-Type": "application/json"},
                timeout=timeouts
            )
        else:
            return jsonify({"error": "Method not supported"}), 405

        return Response(
            response=resp.content,
            status=resp.status_code,
            content_type=resp.headers.get("Content-Type", "application/json")
        )

    except requests.exceptions.RequestException as e:
        logging.error("Forwarding %s %s to %s failed: %s", method, path, url, e)
        if tee_id is None:
            # No job of the caller's is holding an enclave, so this was a guess at
            # the configured address and it did not answer. Say that, rather than
            # surfacing a connection trace about a machine the user has no reason
            # to have heard of.
            return jsonify({
                "title": "No active run",
                "description": (
                    "No enclave is currently running a job for you, so there is "
                    "no live status to report. A finished run's results come from "
                    "the job record, not from here."
                ),
            }), 409
        return jsonify({
            "title": "Broker Error",
            "description": str(e)
        }), 502


def forward_pipeline_request(method, path, timeout=300):
    """Forward pipeline/run requests to the caller's TEE, injecting their username.

    Resolves the target the same way every other proxy route does. It used to
    hardcode ENCLAVE_131_BASE, which in a fleet means one of two wrong answers:
    the named node is deallocated (a 30-second hang, then a 502), or it is up
    running somebody else's job and answers about *that* run.
    """
    base, tee_id = _enclave_base_for_caller()
    url = f"{base}{path}"
    logging.warning("PIPELINE → %s %s via %s", method, path, tee_id or "configured base")
    payload = request.get_json(silent=True) or {}

    username = _get_username_from_jwt()
    if username:
        payload["username"] = username  # always override to prevent spoofing

    # Inject session-derived fields for k-anon pipelines (UI values take precedence)
    if path in ("/run_k_anon_pipeline", "/run_chunkanon_pipeline"):
        session_id = payload.get("session_id")
        if session_id:
            # Scoped to the caller. Unowned, this was the more dangerous of the
            # two lookups: the session's hierarchies and k are injected straight
            # into the pipeline payload, so another user's id here does not just
            # read their data, it steers their anonymisation parameters into
            # this run.
            session = get_session(session_id, username)
            if session:
                if session.get("categorical_hierarchies"):
                    payload["categorical_hierarchies"] = normalize_hierarchies(
                        session["categorical_hierarchies"]
                    )
                if session.get("k") is not None:
                    payload.setdefault("k", session["k"])
                if session.get("suppression_limit") is not None:
                    payload.setdefault("suppression_limit", session["suppression_limit"])

    logging.warning(f"PIPELINE → {method} {path} user={username}")

    _is_pipeline_run = path in ("/run_k_anon_pipeline", "/run_dp_pipeline", "/run_chunkanon_pipeline", "/run_dicom_pipeline")
    _started_at = datetime.now(timezone.utc)
    _start_mono = time.monotonic()

    try:
        if method == "GET":
            resp = requests.get(url, params=request.args, timeout=timeout)
        elif method == "POST":
            resp = requests.post(
                url,
                json=payload,
                headers={"Content-Type": "application/json"},
                timeout=timeout,
            )
        else:
            return jsonify({"error": "Method not supported"}), 405

        # Record run-history for pipeline completions
        if _is_pipeline_run and _auth_api_key():
            _completed_at  = datetime.now(timezone.utc)
            _duration_ms   = int((time.monotonic() - _start_mono) * 1000)
            _pipeline_type = path.lstrip("/").replace("run_", "").replace("_pipeline", "")
            _run_config: dict = {}
            if path in ("/run_k_anon_pipeline", "/run_chunkanon_pipeline"):
                qi = payload.get("quasi_identifiers") or {}
                _run_config = {
                    "k":                payload.get("k"),
                    "suppression_limit": payload.get("suppression_limit"),
                    "quasi_identifiers": (qi.get("categorical") or []) + (qi.get("numerical") or []),
                    "sensitive_column":  payload.get("sensitive_parameter"),
                }
            _fire_history("/p3dx/run-history", {
                "username":      username or "anonymous",
                "run_config":    _run_config,
                "pipeline_type": _pipeline_type,
                "status":        "completed" if resp.status_code == 200 else "failed",
                "started_at":    _started_at.isoformat(),
                "completed_at":  _completed_at.isoformat(),
                "duration_ms":   _duration_ms,
                "error_message": None if resp.status_code == 200 else f"HTTP {resp.status_code}",
            })

        return Response(
            response=resp.content,
            status=resp.status_code,
            content_type=resp.headers.get("Content-Type", "application/json"),
        )

    except requests.exceptions.RequestException as e:
        logging.error(f"Pipeline forwarding failed: {e}")
        if _is_pipeline_run and _auth_api_key():
            _fire_history("/p3dx/run-history", {
                "username":      username or "anonymous",
                "pipeline_type": path.lstrip("/").replace("run_", "").replace("_pipeline", ""),
                "status":        "failed",
                "started_at":    _started_at.isoformat(),
                "completed_at":  datetime.now(timezone.utc).isoformat(),
                "duration_ms":   int((time.monotonic() - _start_mono) * 1000),
                "error_message": str(e),
            })
        return jsonify({
            "title": "Broker Error",
            "description": str(e)
        }), 502


@app.route("/enclave/deploy", methods=["POST"])
def deploy_enclave():
    logging.warning("DEPLOY requested")

    content = request.get_json(silent=True) or {}
    application = str(content.get("application", "")).lower()

    if application:
        if application == "dp":
            compose_url = COMPOSE_URLS.get("dp")
        elif application == "skald":
            compose_url = COMPOSE_URLS.get("skald")
        elif application == "skald-dicom":
            compose_url = COMPOSE_URLS.get("skald_dicom")
        elif application == "skald-image":
            compose_url = COMPOSE_URLS.get("skald_image")
        else:
            return jsonify({
                "title": "Error",
                "description": "Invalid application field"
            }), 400

        payload = {
            "compose_url": compose_url,
            "commands": []
        }
    else:
        payload = {
            "commands": []
        }

    try:
        resp = requests.post(
            f"{ENCLAVE_131_BASE}/enclave/deploy",
            json=payload,
            timeout=10
        )

        if resp.status_code != 200:
            raise RuntimeError(resp.text)

        return jsonify({
            "title": "Success",
            "description": "SKALD application execution has started."
        }), 200

    except Exception as e:
        logging.error(f"Failed to start SKALD: {e}")

        return jsonify({
            "title": "Error",
            "description": str(e)
        }), 500


#: Budget for the JWT poll, in seconds.
#:
#: This blocks a gunicorn thread for its whole duration and there are eight of
#: them, so the old 180s meant eight clicks of the UI's "fetch fresh JWT" button
#: could stall every other request — including the job polling the browser does
#: every three seconds. The browser sets no timeout of its own, so a long budget
#: does not even buy patience: it buys a three-minute spinner ending in the same
#: failure. A prompt, explanatory 504 is the better answer, and the user can
#: click again.
JWT_POLL_SECONDS = int(os.getenv("JWT_POLL_SECONDS", "60"))
JWT_POLL_INTERVAL = int(os.getenv("JWT_POLL_INTERVAL", "3"))


def poll_for_jwt(path, timeout_seconds, interval_seconds):
    deadline = time.time() + timeout_seconds
    # Ask the enclave this caller's job is on, falling back to the configured
    # base exactly as before when they have no job. Hardcoding one address here
    # meant the answer came from whichever enclave that happened to be — which
    # in a fleet is either deallocated or running somebody else's job.
    base, _tee_id = _enclave_base_for_caller()

    while time.time() <= deadline:
        try:
            resp = requests.get(
                f"{base}{path}",
                timeout=10
            )

            if resp.status_code == 200:
                return Response(
                    response=resp.content,
                    status=200,
                    content_type=resp.headers.get("Content-Type", "application/json")
                )

            if resp.status_code == 404:
                time.sleep(interval_seconds)
                continue

            return Response(
                response=resp.content,
                status=resp.status_code,
                content_type=resp.headers.get("Content-Type", "application/json")
            )

        except requests.exceptions.RequestException as e:
            logging.error(f"JWT polling failed: {e}")
            time.sleep(interval_seconds)

    maa_status = {
        "status": "unknown",
        "endpoint": MAA_URL
    }

    try:
        start = time.time()
        maa_resp = requests.get(MAA_URL, timeout=5)
        latency_ms = int((time.time() - start) * 1000)

        maa_status.update({
            "status": "up",
            "http_status": maa_resp.status_code,
            "latency_ms": latency_ms
        })

        reason = (
            "Timeout Error. MAA is working but failed to get JWT."
        )

    except requests.exceptions.Timeout:
        maa_status["status"] = "timeout"
        reason = (
            "Timeout Error. MAA is working but couldn't get JWT."
        )

    except requests.exceptions.RequestException as e:
        maa_status.update({
            "status": "down",
            "error": str(e)
        })
        reason = (
            "Timeout Error. MAA is down. "
        )

    return jsonify({
        "Error: ": reason
    }), 504

@app.route("/enclave/jwt", methods=["GET"])
def proxy_jwt():
    return poll_for_jwt("/enclave/jwt", JWT_POLL_SECONDS, JWT_POLL_INTERVAL)


@app.route("/enclave/jwt/fresh", methods=["GET"])
def proxy_jwt_fresh():
    return poll_for_jwt("/enclave/jwt/fresh", JWT_POLL_SECONDS, JWT_POLL_INTERVAL)


@app.route("/enclave/bundle", methods=["GET"])
def proxy_bundle():
    return forward_request("GET", "/enclave/bundle")


@app.route("/enclave/bundle/upload", methods=["POST"])
def proxy_bundle_upload():
    """Forward the encrypted config bundle, injecting X-User-Sub when known so
    the enclave's direct-upload ownership check (comparing this to the upload
    session's user_sub — see backend-changes-direct-upload.md §2.5) can run.
    Non-direct-upload bundles are unaffected either way."""
    url = f"{ENCLAVE_131_BASE}/enclave/bundle/upload"
    payload = request.get_json(silent=True) or {}
    user_sub = _get_username_from_jwt()

    headers = {"Content-Type": "application/json"}
    if user_sub:
        headers["X-User-Sub"] = user_sub

    try:
        resp = requests.post(url, json=payload, headers=headers, timeout=30)
        return Response(
            response=resp.content,
            status=resp.status_code,
            content_type=resp.headers.get("Content-Type", "application/json"),
        )
    except requests.exceptions.RequestException as e:
        logging.error(f"Bundle upload forwarding failed: {e}")
        return jsonify({"title": "Broker Error", "description": str(e)}), 502


@app.route("/enclave/status", methods=["GET"])
def proxy_status():
    """This caller's run status — live from their enclave, or stored.

    Prefers the enclave that ran the caller's job, because only it has the live
    view while a pipeline is in flight. But an enclave is deallocated minutes
    after finishing, so once it is gone the live answer is either a timeout or
    another user's run. In that case serve the copy captured from the completion
    callback, which is scoped to this caller by construction.

    `GET /jobs/<id>` is the better endpoint — it names the run rather than
    guessing at "the caller's latest" — and this exists for clients that have not
    moved to it.
    """
    live = forward_request("GET", "/enclave/status")
    status = live[1] if isinstance(live, tuple) else getattr(live, "status_code", 200)
    if status < 400:
        return live

    sub = _get_username_from_jwt()
    if sub:
        try:
            from jobs import store
            stored = store.latest_result_for_owner(sub)
        except Exception as e:
            logging.warning("could not read a stored result for %s: %s", sub, e)
            stored = None
        if stored is not None:
            logging.warning("serving stored result for %s (enclave unreachable)", sub)
            return jsonify(stored), 200

    return live


def _stream_output_blob(blob_url: str):
    """Shared handler for /enclave/dicom-output and /enclave/output/download:
    JWT-guard, SSRF-allowlist (is_allowed_output_blob, azure_helpers.py), then
    stream the blob to the browser through this VM's Managed Identity — no SAS
    and no account key ever reaches the client. The blob stays encrypted end
    to end (the decryption key never leaves Key Vault / the enclave). Genuinely
    streams via get_blob_stream()'s stream=True response — never buffers the
    whole (potentially 100+ MB) body in this process.

    UI usage: fetch with the Authorization header, then trigger a download
    from the returned blob (a plain <a download> won't work — it can't send
    the Bearer token).
    """
    if not _get_username_from_jwt():
        return jsonify({"title": "Unauthorized", "description": "Authentication required."}), 401

    if not is_allowed_output_blob(blob_url):
        return jsonify({"title": "Forbidden", "description": "Not an allowed output blob."}), 403

    try:
        upstream = get_blob_stream(blob_url, IMDS_CONFIG)
    except requests.exceptions.HTTPError as e:
        code = e.response.status_code if e.response is not None else 502
        logging.error(f"Output blob fetch failed: HTTP {code}")
        # 404 = blob genuinely missing (client-relevant); anything else is a
        # server-side/storage problem surfaced as 502.
        return jsonify({"title": "Download failed", "description": f"Storage returned {code}."}), (404 if code == 404 else 502)
    except requests.exceptions.RequestException as e:
        logging.error(f"Output blob fetch error: {e}")
        return jsonify({"title": "Broker Error", "description": str(e)}), 502

    filename = blob_url.rstrip("/").split("/")[-1]
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if upstream.headers.get("Content-Length"):
        headers["Content-Length"] = upstream.headers["Content-Length"]

    # Stream in chunks so large outputs aren't buffered fully in memory.
    return Response(
        upstream.iter_content(chunk_size=256 * 1024),
        status=200,
        content_type=upstream.headers.get("Content-Type", "application/octet-stream"),
        headers=headers,
    )


@app.route("/enclave/dicom-output", methods=["GET"])
def dicom_output_download():
    """GET /enclave/dicom-output?url=<outputBlobUrl>   Authorization: Bearer <jwt>"""
    return _stream_output_blob(request.args.get("url", ""))


@app.route("/enclave/output/download", methods=["GET"])
def direct_upload_output_download():
    """Direct-upload output download — generalizes dicom_output_download above
    to the direct-upload feature's `<run_id>.enc` output containers, which
    live in the same allowlisted account+container.
    GET /enclave/output/download?url=<outputBlobUrl>   Authorization: Bearer <jwt>
    """
    return _stream_output_blob(request.args.get("url", ""))


@app.route("/enclave/inference", methods=["GET"])
def proxy_inference():
    return forward_request("GET", "/enclave/inference")


@app.route("/enclave/state", methods=["GET"])
def proxy_state():
    return forward_request("GET", "/enclave/state")


@app.route("/enclave/referencevalues", methods=["GET"])
def proxy_reference_values():
    try:
        secret = fetch_keyvault_secret(KEYVAULT_CONFIG, IMDS_CONFIG)
        return jsonify(secret), 200
    except requests.exceptions.HTTPError as e:
        # A secret that has not been published yet is not a broker failure.
        # Reporting it as 502 said "the gateway is broken" about a system
        # working exactly as configured — the fleet's reference values are
        # deliberately unpublished, so this is the *normal* answer today, and
        # the UI's attestation panel degrades correctly on a 404.
        status = getattr(e.response, "status_code", None)
        if status == 404:
            logging.info("reference values are not published")
            return jsonify({
                "title": "Not published",
                "description": (
                    "Reference values have not been published for this fleet, "
                    "so code identity cannot be verified yet."
                ),
            }), 404
        logging.error(f"Key Vault fetch failed: {e}")
        return jsonify({"title": "Key Vault Error", "description": str(e)}), 502
    except requests.exceptions.RequestException as e:
        logging.error(f"Key Vault fetch failed: {e}")
        return jsonify({
            "title": "Key Vault Error",
            "description": str(e)
        }), 502


@app.route("/run_dp_pipeline", methods=["POST"])
def run_dp_pipeline():
    return forward_pipeline_request("POST", "/run_dp_pipeline")


@app.route("/run_k_anon_pipeline", methods=["POST"])
def run_k_anon_pipeline():
    return forward_pipeline_request("POST", "/run_k_anon_pipeline")


@app.route("/run_chunkanon_pipeline", methods=["POST"])
def run_chunkanon_pipeline():
    return forward_pipeline_request("POST", "/run_chunkanon_pipeline")


@app.route("/save_config", methods=["POST"])
def save_config():
    return forward_pipeline_request("POST", "/save_config", timeout=30)


@app.route("/get_dataset_names", methods=["GET"])
def get_dataset_names():
    return forward_pipeline_request("GET", "/get_dataset_names", timeout=30)


@app.route("/run/status", methods=["GET"])
def run_status():
    return forward_request("GET", "/run/status")


@app.route("/run_dicom_pipeline", methods=["POST"])
def run_dicom_pipeline():
    return forward_pipeline_request("POST", "/run_dicom_pipeline")


@app.route("/build-hierarchy", methods=["POST"])
def build_hierarchy():
    body       = request.get_json(silent=True) or {}
    session_id = body.get("session_id")  # optional
    columns    = body.get("columns", [])

    session = get_session(session_id, _get_username_from_jwt()) if session_id else None

    # columns may be {column, values} objects or bare strings
    columns_payload = []
    skipped = []
    for col in columns:
        if isinstance(col, dict) and col.get("values"):
            columns_payload.append(col)
        else:
            name = col if isinstance(col, str) else col.get("column", "")
            if session:
                values = _get_unique_column_values(session["csv_bytes"], name)
                if values is None:
                    skipped.append(name)
                    continue
                columns_payload.append({"column": name, "values": values})
            else:
                skipped.append(name)

    if not columns_payload:
        return jsonify({"hierarchies": [], "skipped": skipped}), 200

    primary  = _llm_url()
    fallback = _llm_url_fallback()
    # (connect, read): see LLM_CONNECT_TIMEOUT in routes/privacy.py — a dead VM
    # otherwise costs ~135 s per URL before the connect gives up.
    timeout  = (float(os.getenv("LLM_CONNECT_TIMEOUT", "5")), _llm_timeout())
    try:
        resp = requests.post(f"{primary}/build-hierarchy", json={"columns": columns_payload}, timeout=timeout)
    except requests.exceptions.ConnectionError:
        try:
            resp = requests.post(f"{fallback}/build-hierarchy", json={"columns": columns_payload}, timeout=timeout)
        except requests.exceptions.RequestException as e:
            logging.error("LLM /build-hierarchy unreachable: %s", e)
            return jsonify({"error": "LLM_UNAVAILABLE", "message": "Hierarchy service is unavailable. Retry or skip."}), 503
    except requests.exceptions.Timeout:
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

    # Filter out entries where hierarchy is null or empty — never forward a null lattice
    new_hierarchies = [
        h for h in (llm_result.get("hierarchies") or [])
        if h.get("column") and h.get("hierarchy")  # falsy = null, {}, or missing
    ]

    # Store in session if session_id was provided
    if session:
        existing = {h["column"]: h for h in session.get("categorical_hierarchies", [])}
        for h in new_hierarchies:
            existing[h["column"]] = h
        session["categorical_hierarchies"] = list(existing.values())

    return jsonify({
        "hierarchies": new_hierarchies,
        "skipped":     skipped,
    }), 200


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "broker-ok"}), 200


# ── Job scheduler ─────────────────────────────────────────────────────────────
#
# Registered last so the routes above keep their current behaviour and the new
# /jobs surface sits alongside them during cutover. The scheduler thread starts
# at import, which is correct under gunicorn's single worker — see the worker
# note in jobs/scheduler.py before changing the worker count.

from jobs.scheduler import Scheduler          # noqa: E402  (after app construction)
from routes.jobs import register_job_routes   # noqa: E402

scheduler = Scheduler(COMPOSE_URLS)
register_job_routes(app, scheduler)
scheduler.start()


# ── This middleware's own TEE identity ────────────────────────────────────────
#
# The middleware now runs inside a confidential VM and is the party the browser
# attests, so it has to be able to describe itself before it is any use. The
# order below is load-bearing and explained in enclave/identity.py: measure the
# code into PCR15 first, then create or unseal the keypair sealed against it.
#
# Deliberately not fatal. A middleware that cannot attest must not silently
# accept data — but it should still boot and serve /health, so an operator gets
# "attestation unavailable" from a running service they can SSH into, rather
# than a crash loop with the reason buried in a restart log. /attestation
# returns 503 in that state, and a browser that checks it will refuse to upload.

from routes.attestation import register_attestation_routes   # noqa: E402
from routes.feedback import register_feedback_routes   # noqa: E402

register_attestation_routes(app)
register_feedback_routes(app)

if os.getenv("MIDDLEWARE_TEE", "1") == "1":
    try:
        from enclave import identity as _identity, measure as _measure

        _measure.measure(_identity.BASE_DIR)
        _identity.load_or_create()
        logging.getLogger(__name__).info(
            "middleware TEE identity ready: %s", _identity.fingerprint()[:16]
        )
    except Exception:
        logging.getLogger(__name__).exception(
            "middleware TEE identity unavailable — /attestation will return 503 "
            "and clients that verify attestation will refuse to upload"
        )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=4000)