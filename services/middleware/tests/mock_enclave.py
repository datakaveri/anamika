"""A stdlib HTTP stand-in for an enclave manager.

Enough of the real contract to drive the scheduler end to end with no Azure and
no confidential VM: identity/attestation, deploy, the chunked upload receiver,
bundle upload, and a completion callback.

It does NOT do real crypto. Chunk bodies are counted, not decrypted — verifying
AES-GCM here would only test this file. Wire-format compatibility with the real
enclave is the job of the enclave repo's crypto_interop_verify.py.

`fail_mode` makes a mock misbehave on demand so the recovery paths get exercised:
    "deploy"   -> 500 on /enclave/deploy
    "chunk"    -> 500 on the second chunk PUT
    "silent"   -> accepts everything, never calls back (tests the job timeout)
"""

from __future__ import annotations

import base64
import hashlib
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests


def _fake_public_key(tee_id: str) -> str:
    """Deterministic per-TEE stand-in for an SPKI public key.

    Only needs to be stable base64 that fingerprints differently per TEE — the
    scheduler compares fingerprints, it never does RSA with this.
    """
    seed = hashlib.sha256(f"pubkey/{tee_id}".encode()).digest()
    der = (seed * 9)[:270]
    body = base64.b64encode(der).decode()
    lines = [body[i:i + 64] for i in range(0, len(body), 64)]
    return "-----BEGIN PUBLIC KEY-----\n" + "\n".join(lines) + "\n-----END PUBLIC KEY-----\n"


class MockEnclave:
    def __init__(self, tee_id: str, *, fail_mode: str | None = None,
                 callback_url: str | None = None, callback_secret: str = "test-secret",
                 run_seconds: float = 0.05):
        self.tee_id = tee_id
        self.fail_mode = fail_mode
        self.callback_url = callback_url
        self.callback_secret = callback_secret
        self.run_seconds = run_seconds

        self.jwt_exp = int(time.time()) + 3600
        self.public_key = _fake_public_key(tee_id)
        self.key_generation = 0

        # Observable state, for assertions.
        self.deploys: list[str] = []
        #: Job whose deploy has been started and is now waiting for its bundle.
        #: The real enclave reaches this at step 7; see /enclave/state below.
        self.deployed_job: str | None = None
        self.uploads: dict[str, dict] = {}
        self.bundles: list[dict] = []
        self.completed: list[str] = []
        self.concurrent_jobs = 0
        self.max_concurrent_jobs = 0
        #: Pin /enclave/state to "busy" regardless of real activity. Lets a test
        #: assert on the scheduler's busy handling without racing the mock's own
        #: run thread, which finishes in milliseconds.
        self.force_busy = False

        self._lock = threading.Lock()
        self._server = ThreadingHTTPServer(("127.0.0.1", 0), self._handler())
        self.port = self._server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)

    def start(self) -> "MockEnclave":
        self._thread.start()
        return self

    def stop(self) -> None:
        self._server.shutdown()
        self._server.server_close()

    def rotate_key(self) -> None:
        """Simulate the 24h keypair rotation, invalidating any wrapped key held
        for the old public key."""
        with self._lock:
            self.key_generation += 1
            self.public_key = _fake_public_key(f"{self.tee_id}/gen{self.key_generation}")

    # ── Handler ───────────────────────────────────────────────────────────────

    def _handler(mock):  # noqa: N805 - closure over the mock instance
        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass  # keep test output readable

            def _send(self, code: int, payload: dict):
                body = json.dumps(payload).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def _read_body(self) -> bytes:
                length = self.headers.get("Content-Length")
                if length is not None:
                    return self.rfile.read(int(length))
                # Chunked transfer-encoding — what `requests` uses for a
                # file-like body, so this branch is the one the chunk PUT hits.
                chunks = []
                while True:
                    size_line = self.rfile.readline().strip()
                    size = int(size_line.split(b";")[0], 16)
                    if size == 0:
                        self.rfile.readline()
                        break
                    chunks.append(self.rfile.read(size))
                    self.rfile.readline()
                return b"".join(chunks)

            def do_GET(self):
                if self.path == "/enclave/identity":
                    with mock._lock:
                        return self._send(200, {
                            "tee_id": mock.tee_id,
                            "public_key_pem": mock.public_key,
                            "maa_jwt": f"mock-jwt.{mock.tee_id}",
                            "jwt_exp": mock.jwt_exp,
                        })
                if self.path == "/enclave/jwt/fresh":
                    with mock._lock:
                        mock.jwt_exp = int(time.time()) + 3600
                    return self._send(200, {"jwt": "refreshed"})
                if self.path == "/enclave/state":
                    # Mirrors the real enclave's step counter: 0 idle, 1..10
                    # mid-pipeline, 11 complete. The scheduler reads this to
                    # avoid deploying onto an enclave that is still working,
                    # and to know when a deploy has got far enough to be handed
                    # a key.
                    #
                    # Reporting step 7 after a deploy is not decoration. The real
                    # /enclave/deploy is asynchronous — it Popens the deploy
                    # script and returns immediately — and the scheduler now
                    # waits for step 7 ("waiting for bundle") before wrapping a
                    # key. A mock that stayed at 0 until a job was *running*
                    # would deadlock every dispatch, and one that jumped
                    # straight to 10 would hide the wait entirely.
                    with mock._lock:
                        busy = mock.force_busy or mock.concurrent_jobs > 0
                        deployed = mock.deployed_job
                    if busy:
                        step, title = 10, "Running application"
                    elif deployed:
                        step, title = 7, "Waiting for encrypted bundle"
                    else:
                        step, title = 0, "Inactive"
                    return self._send(200, {
                        "step": step,
                        "maxSteps": 11,
                        "title": title,
                        "job_id": deployed or "",
                    })
                return self._send(404, {"error": "not found"})

            def do_POST(self):
                body = self._read_body()
                path = self.path

                if path == "/enclave/deploy":
                    if mock.fail_mode == "deploy":
                        return self._send(500, {"error": "simulated deploy failure"})
                    payload = json.loads(body or b"{}")
                    with mock._lock:
                        mock.deploys.append(payload.get("job_id", ""))
                        mock.deployed_job = payload.get("job_id", "")
                    return self._send(200, {"status": "deploying"})

                if path == "/enclave/upload/init":
                    payload = json.loads(body or b"{}")
                    session_id = payload.get("session_id")
                    if not session_id:
                        # The real enclave must adopt our job_id: the browser
                        # baked it into every chunk's AAD before a TEE existed.
                        return self._send(400, {"error": "session_id is required"})
                    with mock._lock:
                        mock.uploads[session_id] = {"init": payload, "chunks": {}}
                    return self._send(201, {"upload_id": session_id})

                if path.endswith("/complete"):
                    session_id = path.split("/")[3]
                    payload = json.loads(body or b"{}")
                    with mock._lock:
                        session = mock.uploads.get(session_id)
                        if session is None:
                            return self._send(404, {"error": "unknown upload"})
                        session["digest_root"] = payload.get("chunk_digest_root")
                    return self._send(200, {"ok": True})

                if path == "/enclave/bundle/upload":
                    payload = json.loads(body or b"{}")
                    job_id = payload.get("job_id", "")
                    with mock._lock:
                        mock.bundles.append(payload)
                        mock.concurrent_jobs += 1
                        mock.max_concurrent_jobs = max(
                            mock.max_concurrent_jobs, mock.concurrent_jobs
                        )
                    threading.Thread(target=mock._run_job, args=(job_id,), daemon=True).start()
                    return self._send(200, {"ok": True})

                return self._send(404, {"error": "not found"})

            def do_PUT(self):
                body = self._read_body()
                parts = self.path.split("/")
                session_id, index = parts[3], int(parts[5])
                if mock.fail_mode == "chunk" and index == 1:
                    return self._send(500, {"error": "simulated chunk failure"})
                declared = self.headers.get("X-Chunk-SHA256", "")
                actual = hashlib.sha256(body).hexdigest()
                if declared != actual:
                    return self._send(400, {"error": "digest mismatch"})
                with mock._lock:
                    session = mock.uploads.setdefault(session_id, {"chunks": {}})
                    session["chunks"][index] = len(body)
                return self._send(200, {"ok": True})

            def do_DELETE(self):
                session_id = self.path.split("/")[3]
                with mock._lock:
                    mock.uploads.pop(session_id, None)
                return self._send(200, {"ok": True})

        return Handler

    def _clear_deploy(self, job_id: str) -> None:
        """Drop the "waiting for bundle" state once the run is over.

        Left set, /enclave/state would report step 7 forever and the scheduler's
        busy check would treat the enclave as permanently mid-pipeline — it would
        take one job and never another.
        """
        if self.deployed_job == job_id:
            self.deployed_job = None

    def _run_job(self, job_id: str) -> None:
        time.sleep(self.run_seconds)
        with self._lock:
            self.concurrent_jobs -= 1
            self.completed.append(job_id)
            self._clear_deploy(job_id)
        if self.fail_mode == "silent" or not self.callback_url:
            return
        try:
            requests.post(
                f"{self.callback_url}/internal/jobs/{job_id}/callback",
                json={"output_url": f"https://example.invalid/output/{job_id}.enc"},
                headers={"X-Callback-Secret": self.callback_secret},
                timeout=5,
            )
        except requests.exceptions.RequestException:
            pass
