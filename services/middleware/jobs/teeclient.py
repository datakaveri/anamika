"""HTTP client for one enclave manager.

Every call the scheduler makes to a TEE goes through here, so timeouts, error
shapes, and the "which enclave" question all have one home. There is no global
enclave base URL any more — that was the single-TEE assumption, and it is the
thing that made a fleet impossible.

Nothing here decrypts or inspects a payload. Chunk bodies are streamed from the
spool straight to the enclave socket; wrapped keys are forwarded as opaque
base64. If a function in this file ever needs a plaintext key, stop.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import logging
import os
import time

import requests

from jobs import spool

IDENTITY_TIMEOUT = int(os.getenv("TEE_IDENTITY_TIMEOUT", "10"))
DEPLOY_TIMEOUT   = int(os.getenv("TEE_DEPLOY_TIMEOUT", "30"))

#: Separate budget for *reaching* a TEE, as opposed to waiting for its answer.
#: A powered-off VM's address blackholes — the packets are dropped rather than
#: refused — so without a distinct connect timeout every call to a machine that
#: is not there costs the whole read timeout, which for a slow endpoint means
#: minutes. Establishing a TCP connection inside one Azure VNet takes
#: milliseconds; anything approaching this bound means nothing is listening.
CONNECT_TIMEOUT  = int(os.getenv("TEE_CONNECT_TIMEOUT", "5"))

#: Step at which deploy_enclave.py blocks waiting for the encrypted bundle.
#: Steps 1-6 spawn the TEE, mint the per-run keypair, measure the code and image,
#: attest, and publish the JWT; only then is the enclave ready to be given a key.
BUNDLE_WAIT_STEP = int(os.getenv("TEE_BUNDLE_WAIT_STEP", "7"))

#: How long to wait for a deploy to reach that step. Generous: it includes a
#: Docker image pull, which on a cold node with a new image is minutes. The
#: enclave's own bundle wait is 300s, so overshooting that is pointless.
DEPLOY_READY_TIMEOUT = int(os.getenv("TEE_DEPLOY_READY_TIMEOUT", "300"))
DEPLOY_POLL_SECONDS = float(os.getenv("TEE_DEPLOY_POLL_SECONDS", "3"))
JSON_TIMEOUT     = int(os.getenv("TEE_JSON_TIMEOUT", "30"))
CHUNK_TIMEOUT    = int(os.getenv("TEE_CHUNK_TIMEOUT", "300"))
#: Fresh attestation runs AttestationClient plus TPM reads; it is slow on
#: purpose and worth waiting for rather than retrying.
ATTEST_TIMEOUT   = int(os.getenv("TEE_ATTEST_TIMEOUT", "120"))


class TeeError(RuntimeError):
    """A TEE call failed in a way the scheduler should treat as this TEE being
    unusable right now — network failure, or an unexpected status."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


def public_key_fingerprint(public_key: str) -> str:
    """SHA-256 over the DER SubjectPublicKeyInfo, hex.

    Accepts either PEM armour or the bare single-line base64 the enclave puts in
    its attestation client payload — the browser sees the latter and re-armours
    it, so both forms circulate and both must fingerprint identically.

    Pure stdlib on purpose: parsing this with `cryptography` would pull a build
    dependency into a service whose entire job is to *not* handle key material.
    """
    body = "".join(
        line for line in public_key.strip().splitlines()
        if not line.startswith("-----")
    ).strip()
    try:
        der = base64.b64decode(body, validate=True)
    except (binascii.Error, ValueError) as e:
        raise ValueError(f"public key is not valid base64/PEM: {e}") from e
    return hashlib.sha256(der).hexdigest()


class TeeClient:
    def __init__(self, tee_id: str, base_url: str):
        self.tee_id = tee_id
        self.base_url = base_url.rstrip("/")

    def _url(self, path: str) -> str:
        return f"{self.base_url}{path}"

    def _json(self, method: str, path: str, *, timeout: int, **kwargs):
        try:
            resp = requests.request(method, self._url(path),
                                    timeout=(CONNECT_TIMEOUT, timeout), **kwargs)
        except requests.exceptions.RequestException as e:
            raise TeeError(f"{self.tee_id}: {method} {path} failed: {e}") from e
        if resp.status_code >= 400:
            # The body goes to our log but NOT into the exception. The exception
            # string lands in job_events and the user-facing error field, and
            # enclave errors on the upload path can echo request context into
            # it. The operator still needs the reason, though: a bare
            # "POST /enclave/bundle/upload -> 400" cost hours of guessing at
            # which of several plausible causes was the real one.
            body = (resp.text or "")[:500].replace("\n", " ")
            logging.warning("%s: %s %s -> %d: %s",
                            self.tee_id, method, path, resp.status_code, body)
            raise TeeError(f"{self.tee_id}: {method} {path} -> {resp.status_code}",
                           status=resp.status_code)
        try:
            return resp.json()
        except ValueError:
            return {}

    # ── Registry ──────────────────────────────────────────────────────────────

    def identity(self) -> dict:
        """`{tee_id, public_key_pem, key_fingerprint, maa_jwt, jwt_exp, ...}`.

        The scheduler's cheap liveness+freshness poll. Note the fingerprint is
        recomputed locally rather than trusted from the response — the enclave
        has no reason to lie, but the value gates whether a wrapped key is still
        usable, so deriving it from the key itself removes the question.
        """
        data = self._json("GET", "/enclave/identity", timeout=IDENTITY_TIMEOUT)
        pem = data.get("public_key_pem") or data.get("public_key")
        if pem:
            data["key_fingerprint"] = public_key_fingerprint(pem)
            data["public_key_pem"] = pem
        return data

    def state(self) -> dict:
        return self._json("GET", "/enclave/state", timeout=IDENTITY_TIMEOUT)

    def status(self) -> dict:
        return self._json("GET", "/enclave/status", timeout=JSON_TIMEOUT)

    def wait_until_ready_for_bundle(self, job_id: str, timeout: int = DEPLOY_READY_TIMEOUT) -> None:
        """Block until the enclave's deploy has reached the bundle wait.

        `POST /enclave/deploy` only *spawns* deploy_enclave.py — it Popens the
        subprocess and answers "execution has started" within milliseconds. The
        enclave then works through eleven steps, minting its per-run keypair at
        step 2 and blocking for the bundle at step 7.

        That gap is not cosmetic. Attesting and wrapping a key in the first few
        milliseconds captures whatever keypair the *previous* run left behind,
        which deploy is about to replace — so the enclave receives a bundle it
        cannot decrypt and answers a bare 400. Waiting until it is actually
        asking for the bundle is what makes the key we wrap the key it holds.

        Polls rather than trusting a fixed sleep: the deploy pulls a Docker image
        and its duration is not predictable, and a sleep long enough to be safe
        would be wasted on every fast dispatch.
        """
        deadline = time.monotonic() + timeout
        last_step = -1
        while time.monotonic() < deadline:
            try:
                state = self.state()
            except TeeError:
                # A restarting enclave manager refuses connections briefly.
                # Keep waiting; the deadline is the real limit.
                time.sleep(DEPLOY_POLL_SECONDS)
                continue

            step = int(state.get("step", 0) or 0)
            reported = state.get("job_id") or ""
            # A step count belonging to some other job says nothing about ours.
            if reported and reported != job_id:
                raise TeeError(
                    f"{self.tee_id} is running job {reported}, not {job_id}"
                )
            if step != last_step:
                logging.info("%s deploy at step %d/%s", self.tee_id, step,
                             state.get("maxSteps", "?"))
                last_step = step
            if step >= BUNDLE_WAIT_STEP:
                return
            time.sleep(DEPLOY_POLL_SECONDS)

        raise TeeError(
            f"{self.tee_id} did not reach the bundle wait (step {BUNDLE_WAIT_STEP}) "
            f"within {timeout}s; last seen at step {last_step}"
        )

    def fresh_jwt(self) -> dict:
        return self._json("GET", "/enclave/jwt/fresh", timeout=ATTEST_TIMEOUT)

    # ── Job lifecycle ─────────────────────────────────────────────────────────

    def deploy(self, compose_url: str, job_id: str) -> dict:
        """Start the application stack for a job.

        `job_id` is threaded through so the enclave stamps its state and status
        with it. Without that, a status poll that arrives just after a previous
        job finished is indistinguishable from this job's own status — which is
        exactly the confusion a singleton status endpoint invites.
        """
        return self._json(
            "POST", "/enclave/deploy", timeout=DEPLOY_TIMEOUT,
            json={"compose_url": compose_url, "job_id": job_id},
        )

    def upload_init(self, job_id: str, owner_sub: str, body: dict) -> dict:
        """Open an upload session on the enclave, keyed by our job_id.

        The enclave must adopt `session_id` rather than minting its own: the
        browser encrypted these chunks before any TEE was chosen, and the
        per-chunk AAD is "{session_id}:{index}:{total}". If the enclave used a
        fresh uuid here, every chunk would fail its AEAD check.
        """
        payload = {**body, "session_id": job_id}
        return self._json(
            "POST", "/enclave/upload/init", timeout=JSON_TIMEOUT,
            json=payload, headers={"X-User-Sub": owner_sub},
        )

    def upload_chunk(self, job_id: str, owner_sub: str, index: int, sha256: str) -> None:
        """Stream one spooled chunk to the enclave.

        `sha256` must be the digest of the PLAINTEXT, not of the ciphertext we
        stored. The enclave decrypts first and checks the result against this
        header, so sending our own ciphertext digest makes every chunk fail with
        a 400 that says nothing about the cause.

        The file object is handed to `requests` directly so the body flows
        disk -> socket without passing through the heap. Content-Length is left
        unset for the same reason as the old proxy path: `requests` falls back to
        chunked transfer-encoding for a file-like body, and setting both headers
        produces a request the enclave cannot parse.
        """
        headers = {
            "Content-Type": "application/octet-stream",
            "X-Chunk-SHA256": sha256,
            "X-User-Sub": owner_sub,
        }
        url = self._url(f"/enclave/upload/{job_id}/chunk/{index}")
        try:
            with spool.open_chunk(job_id, index) as fh:
                resp = requests.put(url, data=fh, headers=headers,
                                    timeout=(CONNECT_TIMEOUT, CHUNK_TIMEOUT))
        except OSError as e:
            raise TeeError(f"{self.tee_id}: spool read failed for chunk {index}: {e}") from e
        except requests.exceptions.RequestException as e:
            raise TeeError(f"{self.tee_id}: chunk {index} PUT failed: {e}") from e
        if resp.status_code != 200:
            raise TeeError(f"{self.tee_id}: chunk {index} PUT -> {resp.status_code}",
                           status=resp.status_code)

    def upload_complete(self, job_id: str, owner_sub: str, digest_root: str) -> dict:
        return self._json(
            "POST", f"/enclave/upload/{job_id}/complete", timeout=JSON_TIMEOUT,
            json={"chunk_digest_root": digest_root},
            headers={"X-User-Sub": owner_sub},
        )

    def upload_abort(self, job_id: str, owner_sub: str) -> None:
        """Best-effort cleanup of a half-pushed upload. Failure here is not worth
        failing the job over — the enclave sweeps stale sessions on its own."""
        try:
            requests.delete(
                self._url(f"/enclave/upload/{job_id}"),
                headers={"X-User-Sub": owner_sub}, timeout=JSON_TIMEOUT,
            )
        except requests.exceptions.RequestException as e:
            logging.warning("%s: upload abort for %s failed: %s", self.tee_id, job_id, e)

    def bundle_upload(self, job_id: str, owner_sub: str, bundle: dict) -> dict:
        """Hand over the encrypted config/URL bundle. Never logged — it carries
        wrapped keys and Fernet tokens."""
        return self._json(
            "POST", "/enclave/bundle/upload", timeout=JSON_TIMEOUT,
            json=bundle, headers={"X-User-Sub": owner_sub},
        )
