"""Direct dataset upload — the middleware's job here is a dumb pipe.

Every route below proxies ciphertext plus an RSA-wrapped key it cannot
unwrap, in both directions, to the enclave (`enclave_base`). It never
decrypts, never inspects chunk bodies, and never logs or persists chunk
bodies, wrapped keys, or IVs. See backend-changes-direct-upload.md §1.

The UploadTracker below is ADVISORY ONLY — the enclave is the source of
truth for whether an upload_id exists. It exists purely to bound
concurrency/quota/rate per user; a chunk PUT for an upload_id the tracker
doesn't know is still forwarded, never rejected here. Two reasons this
matters: a middleware restart wipes this in-process state while the
enclave's sessions survive fine, and resume-after-reload skips /init
entirely (the browser goes straight to /status then chunk PUTs on the
existing upload_id) — a gating tracker would break resume by construction.
"""

import logging
import math
import os
import threading
import time
from datetime import datetime, timezone, timedelta

import requests
from flask import jsonify, request, Response

from routes.privacy import _extract_username_from_request


# ── Config (env-overridable; defaults mirror backend-changes-direct-upload.md §2.7) ──

_MB = 1024 * 1024

MAX_CHUNKS               = int(os.getenv("UPLOAD_MAX_CHUNKS", "16"))
MAX_CHUNK_BYTES           = int(os.getenv("UPLOAD_MAX_CHUNK_BYTES", str(64 * _MB + 64)))
MAX_TOTAL_BYTES = {
    "csv":   int(os.getenv("UPLOAD_MAX_BYTES_CSV",   str(100 * _MB))),
    "json":  int(os.getenv("UPLOAD_MAX_BYTES_JSON",  str(100 * _MB))),
    "excel": int(os.getenv("UPLOAD_MAX_BYTES_EXCEL", str(25 * _MB))),
    "dicom": int(os.getenv("UPLOAD_MAX_BYTES_DICOM", str(100 * _MB))),
}
MAX_CONCURRENT_SESSIONS_PER_USER = int(os.getenv("UPLOAD_MAX_CONCURRENT_PER_USER", "1"))
SESSION_TTL_MINUTES       = int(os.getenv("UPLOAD_SESSION_TTL_MINUTES", "30"))
USER_BYTES_PER_HOUR       = int(os.getenv("UPLOAD_USER_BYTES_PER_HOUR", str(500 * _MB)))
CHUNK_PUTS_PER_MIN        = int(os.getenv("UPLOAD_CHUNK_PUTS_PER_MIN", "60"))
CHUNK_TIMEOUT             = int(os.getenv("UPLOAD_CHUNK_TIMEOUT", "300"))
UPLOAD_JSON_TIMEOUT       = int(os.getenv("UPLOAD_JSON_TIMEOUT", "30"))
SWEEP_INTERVAL_SECONDS    = 60


def _ceil_div(a: int, b: int) -> int:
    return -(-a // b)


# ── Advisory tracker: concurrency (last-wins), rolling quota, rate limit ──────

class UploadTracker:
    def __init__(self):
        self._lock = threading.Lock()
        self._sessions: dict[str, dict] = {}      # upload_id -> {user_sub, created_at, last_activity}
        self._user_active: dict[str, str] = {}     # user_sub -> current upload_id
        self._user_bytes: dict[str, list] = {}      # user_sub -> [(ts, bytes), ...] rolling 1h window
        self._user_chunk_times: dict[str, list] = {}  # user_sub -> [ts, ...] rolling 60s window

    def start_session(self, user_sub: str, upload_id: str) -> None:
        """Record a new session, evicting this user's prior one (last-wins).

        Concurrency here is enforced by construction, not by rejecting a
        second /init: the frontend only ever runs one upload at a time, so a
        fresh /init always means the previous one was abandoned. Locking a
        user out for the full TTL because they closed a tab mid-upload would
        surface as a confusing 429 on their very next attempt.
        """
        now = time.monotonic()
        with self._lock:
            prev = self._user_active.get(user_sub)
            if prev is not None:
                self._sessions.pop(prev, None)
            self._user_active[user_sub] = upload_id
            self._sessions[upload_id] = {
                "user_sub": user_sub,
                "created_at": now,
                "last_activity": now,
            }

    def touch(self, upload_id: str) -> None:
        with self._lock:
            session = self._sessions.get(upload_id)
            if session:
                session["last_activity"] = time.monotonic()

    def release(self, user_sub: str, upload_id: str) -> None:
        with self._lock:
            self._sessions.pop(upload_id, None)
            if self._user_active.get(user_sub) == upload_id:
                del self._user_active[user_sub]

    def check_rate(self, user_sub: str) -> bool:
        """Sliding 60s window on chunk PUTs. Records the attempt regardless of
        outcome — this bounds request rate, not successful bytes."""
        now = time.monotonic()
        cutoff = now - 60
        with self._lock:
            times = [t for t in self._user_chunk_times.get(user_sub, []) if t > cutoff]
            if len(times) >= CHUNK_PUTS_PER_MIN:
                self._user_chunk_times[user_sub] = times
                return False
            times.append(now)
            self._user_chunk_times[user_sub] = times
            return True

    def check_quota(self, user_sub: str, additional_bytes: int) -> bool:
        """Rolling 1h byte quota. Checks only — call record_bytes() after a
        successful forward. Quota is charged on bytes actually sent to the
        enclave, not bytes declared at /init, so abandoned/failed uploads
        don't burn it."""
        now = time.monotonic()
        cutoff = now - 3600
        with self._lock:
            entries = [e for e in self._user_bytes.get(user_sub, []) if e[0] > cutoff]
            self._user_bytes[user_sub] = entries
            used = sum(n for _, n in entries)
            return used + additional_bytes <= USER_BYTES_PER_HOUR

    def record_bytes(self, user_sub: str, n: int) -> None:
        with self._lock:
            self._user_bytes.setdefault(user_sub, []).append((time.monotonic(), n))

    def purge_expired(self) -> None:
        now = time.monotonic()
        cutoff = now - SESSION_TTL_MINUTES * 60
        with self._lock:
            stale = [uid for uid, s in self._sessions.items() if s["last_activity"] < cutoff]
            for uid in stale:
                user_sub = self._sessions[uid]["user_sub"]
                del self._sessions[uid]
                if self._user_active.get(user_sub) == uid:
                    del self._user_active[user_sub]


def _start_sweeper(tracker: UploadTracker) -> None:
    def _loop():
        while True:
            time.sleep(SWEEP_INTERVAL_SECONDS)
            try:
                tracker.purge_expired()
            except Exception as e:
                logging.warning("Upload tracker sweep failed: %s", e)

    threading.Thread(target=_loop, daemon=True).start()


# ── Route registration ────────────────────────────────────────────────────────

def register_upload_routes(app, enclave_base: str):
    tracker = UploadTracker()
    _start_sweeper(tracker)

    def _unauthorized():
        return jsonify({"title": "Unauthorized", "description": "Authentication required."}), 401

    def _proxy_json(method: str, path: str, user_sub: str, timeout: int = UPLOAD_JSON_TIMEOUT):
        """Small JSON proxy for init/status/complete/delete — never touches the
        chunk body path. Never logs the payload (may carry wrapped keys/IVs)."""
        url = f"{enclave_base}{path}"
        headers = {"X-User-Sub": user_sub}
        try:
            if method == "GET":
                resp = requests.get(url, headers=headers, timeout=timeout)
            elif method == "DELETE":
                resp = requests.delete(url, headers=headers, timeout=timeout)
            else:
                body = request.get_json(silent=True) or {}
                headers["Content-Type"] = "application/json"
                resp = requests.request(method, url, json=body, headers=headers, timeout=timeout)
        except requests.exceptions.RequestException as e:
            logging.error("Upload proxy %s %s failed: %s", method, path, e)
            return None, jsonify({"title": "Broker Error", "description": str(e)}), 502
        return resp, None, None

    @app.route("/enclave/upload/init", methods=["POST"])
    def upload_init():
        user_sub = _extract_username_from_request()
        if not user_sub:
            return _unauthorized()

        body = request.get_json(silent=True) or {}
        fmt = str(body.get("format", "")).lower()
        cap = MAX_TOTAL_BYTES.get(fmt)
        if cap is None:
            return jsonify({"title": "Invalid format", "description": f"Unsupported format '{fmt}'."}), 400

        total_bytes = body.get("total_bytes")
        chunk_size = body.get("chunk_size")
        total_chunks = body.get("total_chunks")
        if not isinstance(total_bytes, int) or total_bytes <= 0:
            return jsonify({"title": "Invalid body", "description": "total_bytes must be a positive integer."}), 400
        if not isinstance(chunk_size, int) or chunk_size <= 0:
            return jsonify({"title": "Invalid body", "description": "chunk_size must be a positive integer."}), 400
        if total_bytes > cap:
            return jsonify({"title": "File too large", "description": f"{fmt} uploads are capped at {cap} bytes."}), 413
        expected_chunks = _ceil_div(total_bytes, chunk_size)
        if total_chunks != expected_chunks or total_chunks > MAX_CHUNKS:
            return jsonify({
                "title": "Invalid chunking",
                "description": "total_chunks must equal ceil(total_bytes / chunk_size) and not exceed the maximum.",
            }), 400

        resp, err_resp, err_code = _proxy_json("POST", "/enclave/upload/init", user_sub)
        if resp is None:
            return err_resp, err_code

        if resp.status_code == 201:
            try:
                upload_id = resp.json().get("upload_id")
            except ValueError:
                upload_id = None
            if upload_id:
                tracker.start_session(user_sub, upload_id)

        return Response(resp.content, status=resp.status_code,
                         content_type=resp.headers.get("Content-Type", "application/json"))

    @app.route("/enclave/upload/<upload_id>/chunk/<int:index>", methods=["PUT"])
    def upload_chunk(upload_id, index):
        user_sub = _extract_username_from_request()
        if not user_sub:
            return _unauthorized()

        sha = request.headers.get("X-Chunk-SHA256")
        if not sha:
            return jsonify({"title": "Missing header", "description": "X-Chunk-SHA256 is required."}), 400

        content_length_hdr = request.headers.get("Content-Length")
        declared_bytes = None
        if content_length_hdr:
            try:
                declared_bytes = int(content_length_hdr)
            except ValueError:
                declared_bytes = None
            if declared_bytes is not None and declared_bytes > MAX_CHUNK_BYTES:
                return jsonify({
                    "title": "Chunk too large",
                    "description": f"Chunk exceeds the {MAX_CHUNK_BYTES}-byte limit.",
                }), 413

        if index >= MAX_CHUNKS or index < 0:
            return jsonify({"title": "Invalid index", "description": "Chunk index out of range."}), 400

        if not tracker.check_rate(user_sub):
            return jsonify({
                "title": "Rate limited",
                "description": "Too many chunk uploads — slow down and retry shortly.",
            }), 429

        # Hourly per-user byte quota disabled — revisit if enclave cost/abuse
        # becomes a concern. See UploadTracker.check_quota / USER_BYTES_PER_HOUR.
        # if declared_bytes and not tracker.check_quota(user_sub, declared_bytes):
        #     return jsonify({
        #         "title": "Quota exceeded",
        #         "description": "Hourly upload quota exceeded. Try again later.",
        #     }), 429

        # Deliberately do NOT forward Content-Length here, even though we have
        # it from the inbound request (used above only for the size check).
        # `request.stream` has no computable length, so `requests` falls back
        # to chunked transfer-encoding for the outbound PUT regardless — if we
        # also set an explicit Content-Length, `requests` ends up sending both
        # headers at once, which the receiving server cannot parse correctly
        # (confirmed against a local mock: `OSError: Invalid chunk header`).
        # Chunked is a normal, fully valid encoding here; nothing downstream
        # needs Content-Length specifically.
        fwd_headers = {
            "Content-Type": "application/octet-stream",
            "X-Chunk-SHA256": sha,
            "X-User-Sub": user_sub,
        }

        url = f"{enclave_base}/enclave/upload/{upload_id}/chunk/{index}"
        try:
            # request.stream: never request.get_data(), which would
            # materialise the whole chunk. This is the one route in the
            # feature where a body actually flows through — do not transform
            # it (it's AEAD-authenticated ciphertext; re-encoding or
            # re-chunking it breaks decryption with no useful error).
            resp = requests.put(url, data=request.stream, headers=fwd_headers, timeout=CHUNK_TIMEOUT)
        except requests.exceptions.RequestException as e:
            logging.error("Chunk PUT forward failed (upload_id=%s index=%s): %s", upload_id, index, e)
            return jsonify({"title": "Broker Error", "description": str(e)}), 502

        if resp.status_code == 200:
            tracker.touch(upload_id)
            if declared_bytes:
                tracker.record_bytes(user_sub, declared_bytes)

        return Response(resp.content, status=resp.status_code,
                         content_type=resp.headers.get("Content-Type", "application/json"))

    @app.route("/enclave/upload/<upload_id>/status", methods=["GET"])
    def upload_status(upload_id):
        user_sub = _extract_username_from_request()
        if not user_sub:
            return _unauthorized()
        resp, err_resp, err_code = _proxy_json("GET", f"/enclave/upload/{upload_id}/status", user_sub)
        if resp is None:
            return err_resp, err_code
        return Response(resp.content, status=resp.status_code,
                         content_type=resp.headers.get("Content-Type", "application/json"))

    @app.route("/enclave/upload/<upload_id>/complete", methods=["POST"])
    def upload_complete(upload_id):
        user_sub = _extract_username_from_request()
        if not user_sub:
            return _unauthorized()
        resp, err_resp, err_code = _proxy_json("POST", f"/enclave/upload/{upload_id}/complete", user_sub)
        if resp is None:
            return err_resp, err_code
        if resp.status_code == 200:
            tracker.release(user_sub, upload_id)
        return Response(resp.content, status=resp.status_code,
                         content_type=resp.headers.get("Content-Type", "application/json"))

    @app.route("/enclave/upload/<upload_id>", methods=["DELETE"])
    def upload_delete(upload_id):
        user_sub = _extract_username_from_request()
        if not user_sub:
            return _unauthorized()
        resp, err_resp, err_code = _proxy_json("DELETE", f"/enclave/upload/{upload_id}", user_sub)
        # Release our tracker slot regardless of upstream outcome — the user
        # wants out, and the tracker is advisory only.
        tracker.release(user_sub, upload_id)
        if resp is None:
            return err_resp, err_code
        return Response(resp.content, status=resp.status_code,
                         content_type=resp.headers.get("Content-Type", "application/json"))
