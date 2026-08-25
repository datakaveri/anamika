"""The scheduler: one thread that moves jobs through the fleet.

Runs as a single daemon thread inside the one gunicorn worker. That singleton
property is load-bearing — see the worker note in enclavemanager.service. If the
service ever needs more than one worker, the tick must move behind an advisory
lock (or the store's BEGIN IMMEDIATE claim must be extended to cover the whole
tick), or two schedulers will fight over the same idle TEE.

Each tick does five things, in this order and for a reason:

  1. reclaim   — free TEEs held by dead jobs, before anything tries to use them
  2. expire    — drop ASSIGNED jobs whose browser never came back with a key
  3. refresh   — update the registry so step 4 assigns against current truth
  4. assign    — hand idle TEEs to queued jobs
  5. dispatch  — push payloads to TEEs that are keyed and ready
  6. power     — start TEEs the queue needs, deallocate ones it doesn't

Getting reclaim before assign matters: a TEE whose job died is idle, and the
queue should be able to use it in the same tick rather than waiting for the next.

Dispatch is the only slow step (it streams the whole payload). It runs in a
worker thread per job so one 100 MB push does not stall the tick loop and stop
every other job from being assigned.
"""

from __future__ import annotations

import logging
import threading
import time

from jobs import azure_compute, config, model, spool, store
from jobs.teeclient import TeeClient, TeeError

log = logging.getLogger("scheduler")


class Scheduler:
    def __init__(self, compose_urls: dict[str, str]):
        self._compose_urls = compose_urls
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        #: job_id -> thread, for dispatches in flight. Guards against a second
        #: tick dispatching a job the first tick is still pushing.
        self._dispatching: dict[str, threading.Thread] = {}
        self._dispatch_lock = threading.Lock()
        #: tee_id -> monotonic timestamp of last identity poll.
        self._last_poll: dict[str, float] = {}
        #: job_id -> monotonic timestamp of last liveness poll for a RUNNING job.
        self._last_liveness: dict[str, float] = {}
        #: TEEs we have asked Azure to start, so we don't spam the control plane
        #: while a VM boots.
        self._starting: dict[str, float] = {}

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    def start(self) -> None:
        store.init_db()
        spool.ensure_root()
        self._seed_fleet()
        self._thread = threading.Thread(target=self._loop, name="scheduler", daemon=True)
        self._thread.start()
        log.warning("scheduler started")

    def stop(self) -> None:
        self._stop.set()

    def _seed_fleet(self) -> None:
        for entry in config.load_fleet():
            store.upsert_tee(
                entry["tee_id"], entry["base_url"], entry.get("azure_vm_id")
            )
        log.warning("fleet seeded: %d TEEs", len(store.list_tees()))

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.tick()
            except Exception:
                # A scheduler that dies takes the queue with it. Log and keep
                # going; a persistently broken tick shows up as jobs stuck in
                # QUEUED, which is visible on /fleet.
                log.exception("scheduler tick failed")
            self._stop.wait(config.TICK_SECONDS)

    # ── Tick ──────────────────────────────────────────────────────────────────

    def tick(self) -> None:
        self._reclaim()
        self._expire_unkeyed()
        self._refresh_registry()
        self._assign()
        self._dispatch_ready()
        self._manage_power()

    def _reclaim(self) -> None:
        """Free TEEs held by jobs that are genuinely dead — and only those."""
        self._check_running_liveness()

        # A dispatch that died mid-push leaves DISPATCHING behind. The thread is
        # gone; nothing will ever advance it.
        for job in store.jobs_stalled_in(model.DISPATCHING, config.JOB_STALL_SECONDS):
            with self._dispatch_lock:
                live = self._dispatching.get(job["job_id"])
            if live is None or not live.is_alive():
                self._requeue_or_fail(job, "dispatch thread died")

        for job in store.jobs_stalled_in(model.UPLOADING, config.UPLOAD_TTL_SECONDS):
            self._terminate(job, model.FAILED, "upload abandoned")
        for job in store.jobs_stalled_in(model.CREATED, config.UPLOAD_TTL_SECONDS):
            self._terminate(job, model.FAILED, "never uploaded")

    def _check_running_liveness(self) -> None:
        """Poll running enclaves and fail only the ones that have gone silent.

        Anonymisation can run for hours, so elapsed time says nothing about
        health. What matters is whether the enclave still answers and still
        reports itself mid-pipeline. Every such answer resets the stall clock,
        so a long job is never killed for being long — only for being dead.

        The poll is deliberately infrequent (default 5 min): a status call on a
        busy enclave competes with the pipeline for a small VM's CPU.
        """
        now = time.monotonic()
        for job in store.jobs_in_state(model.RUNNING):
            job_id = job["job_id"]

            if config.JOB_MAX_RUNTIME_SECONDS and job["started_at"]:
                if store.now() - job["started_at"] > config.JOB_MAX_RUNTIME_SECONDS:
                    self._requeue_or_fail(job, "exceeded the absolute runtime ceiling")
                    continue

            if now - self._last_liveness.get(job_id, 0) < config.JOB_POLL_SECONDS:
                # Not due for a poll. Fall through to the stall check so a job
                # whose TEE vanished still gets reaped.
                pass
            else:
                self._last_liveness[job_id] = now
                if self._job_alive(job):
                    # Touching updated_at is what resets the stall window.
                    store.set_fields(job_id)
                    continue

            if store.now() - job["updated_at"] > config.JOB_STALL_SECONDS:
                self._requeue_or_fail(
                    job,
                    f"no completion callback and no sign of life for "
                    f"{config.JOB_STALL_SECONDS}s",
                )

    def _job_alive(self, job: dict) -> bool:
        """True if the enclave still answers and still looks busy with this job."""
        tee = store.get_tee(job["tee_id"]) if job["tee_id"] else None
        if tee is None:
            return False
        client = TeeClient(tee["tee_id"], tee["base_url"])
        try:
            state = client.state()
        except TeeError:
            return False
        step = int(state.get("step", 0) or 0)
        # A stamped job_id that isn't ours means the enclave moved on to
        # something else and our job is never coming back.
        reported = state.get("job_id")
        if reported and reported != job["job_id"]:
            return False
        return 0 < step <= 11

    def _expire_unkeyed(self) -> None:
        """Release TEEs held by jobs whose browser never posted a wrapped key.

        This is the cost of wrap-at-assignment: a closed tab strands both the
        job and a confidential VM. The TTL bounds the VM half; the job is lost
        either way, because its data key only ever existed in that tab.
        """
        now = store.now()
        for job in store.jobs_in_state(model.ASSIGNED):
            deadline = job.get("key_deadline")
            if deadline and now > deadline:
                self._terminate(job, model.EXPIRED,
                                "browser did not supply a wrapped key before the deadline")

    def _refresh_registry(self) -> None:
        now = time.monotonic()
        for tee in store.list_tees():
            tee_id = tee["tee_id"]
            if not tee["enabled"]:
                continue
            if now - self._last_poll.get(tee_id, 0) < config.IDENTITY_POLL_SECONDS:
                continue
            self._last_poll[tee_id] = now
            self._poll_tee(tee)

    def _poll_tee(self, tee: dict) -> None:
        tee_id = tee["tee_id"]
        client = TeeClient(tee_id, tee["base_url"])
        try:
            identity = client.identity()
        except TeeError as e:
            # A deallocated TEE is unreachable by definition — that is expected,
            # not a fault, so only flag health when we believed it was running.
            if tee["power_state"] == "running":
                log.warning("registry: %s unreachable: %s", tee_id, e)
                store.update_tee(tee_id, health="unreachable")
            # Reconcile against the control plane. Without this a TEE that we
            # asked to deallocate stays 'deallocating' forever — it never
            # answers again, so nothing else would ever correct the record, and
            # `startable_tees` (which wants 'deallocated') would never pick it
            # up. The fleet would quietly shrink by one machine per power cycle.
            if tee["azure_vm_id"] and tee["power_state"] != "deallocated":
                actual = azure_compute.power_state(tee["azure_vm_id"])
                if actual != tee["power_state"]:
                    log.warning("registry: %s power state %s -> %s",
                                tee_id, tee["power_state"], actual)
                    store.update_tee(tee_id, power_state=actual)
            return

        self._starting.pop(tee_id, None)
        jwt_exp = int(identity.get("jwt_exp") or 0)
        healthy = bool(identity.get("public_key_pem")) and jwt_exp > store.now()

        health = "ok" if healthy else "unattested"
        if healthy and tee["current_job_id"] is None and self._enclave_busy(client):
            # We think this TEE is free but it is still executing — almost always
            # a job we timed out and requeued while the enclave kept working.
            # Assigning now would land a deploy on a busy enclave, which the
            # enclave survives by restarting itself, destroying whatever was
            # running. Wait for it to go idle instead.
            health = "busy"
        store.update_tee(
            tee_id,
            public_key_pem=identity.get("public_key_pem"),
            key_fingerprint=identity.get("key_fingerprint"),
            maa_jwt=identity.get("maa_jwt"),
            jwt_exp=jwt_exp,
            power_state="running",
            health=health,
            last_seen=store.now(),
        )
        if health == "ok" and tee["idle_since"] is None and tee["current_job_id"] is None:
            store.release_tee(tee_id)

        if 0 < jwt_exp - store.now() < config.JWT_REFRESH_MARGIN_SECONDS:
            self._refresh_attestation(tee_id, client)

    @staticmethod
    def _enclave_busy(client: TeeClient) -> bool:
        """True while the enclave is mid-pipeline.

        The enclave reports progress as a step number: 0 is "Inactive" and 11 is
        the final "Secure Computation Complete", so anything strictly between
        them means work is in flight. An unreadable state is treated as busy —
        failing closed costs a scheduling round, failing open costs a job.
        """
        try:
            step = int(client.state().get("step", 0))
        except (TeeError, TypeError, ValueError):
            return True
        return 0 < step < 11

    def _refresh_attestation(self, tee_id: str, client: TeeClient) -> None:
        """Re-attest a TEE whose token is nearing expiry.

        Only safe while the TEE holds no job: /enclave/jwt/fresh does TPM work
        and, on the current enclave code, can regenerate the keypair if it finds
        the key files missing. Never do this under a running job.
        """
        tee = store.get_tee(tee_id)
        if tee is None or tee["current_job_id"]:
            return
        try:
            client.fresh_jwt()
        except TeeError as e:
            log.warning("re-attestation of %s failed: %s", tee_id, e)
            return
        try:
            identity = client.identity()
        except TeeError:
            return
        store.update_tee(
            tee_id,
            public_key_pem=identity.get("public_key_pem"),
            key_fingerprint=identity.get("key_fingerprint"),
            maa_jwt=identity.get("maa_jwt"),
            jwt_exp=int(identity.get("jwt_exp") or 0),
            health="ok",
        )
        log.warning("re-attested %s", tee_id)

    def _assign(self) -> None:
        for job in store.jobs_in_state(model.QUEUED):
            claim = store.claim_tee_for_job(job["job_id"], config.KEY_TTL_SECONDS)
            if claim is None:
                # Nothing free. Queue is FIFO, so stop rather than letting a
                # later job jump ahead into a TEE that frees up mid-scan.
                break
            tee_id, state = claim
            log.warning("assigned job %s -> %s (%s)", job["job_id"], tee_id, state)

    def _dispatch_ready(self) -> None:
        for job in store.jobs_in_state(model.KEYED):
            job_id = job["job_id"]
            with self._dispatch_lock:
                existing = self._dispatching.get(job_id)
                if existing is not None and existing.is_alive():
                    continue
                thread = threading.Thread(
                    target=self._dispatch, args=(job_id,),
                    name=f"dispatch-{job_id[:8]}", daemon=True,
                )
                self._dispatching[job_id] = thread
            thread.start()

    def _manage_power(self) -> None:
        queued = len(store.jobs_in_state(model.QUEUED))
        if queued:
            self._start_for_demand(queued)
        else:
            self._deallocate_idle()

    def _start_for_demand(self, queued: int) -> None:
        candidates = store.startable_tees()
        booting = len(self._starting)
        need = queued - booting
        for tee in candidates[:max(0, need)]:
            vm_id = tee["azure_vm_id"]
            if not vm_id:
                continue
            try:
                azure_compute.start(vm_id)
            except azure_compute.ComputeError as e:
                log.warning("failed to start %s: %s", tee["tee_id"], e)
                continue
            self._starting[tee["tee_id"]] = time.monotonic()
            store.update_tee(tee["tee_id"], power_state="starting")
            log.warning("starting %s for queue depth %d", tee["tee_id"], queued)

    def _deallocate_idle(self) -> None:
        for tee in store.idle_tees(config.IDLE_DEALLOCATE_SECONDS):
            vm_id = tee["azure_vm_id"]
            if not vm_id:
                continue
            try:
                azure_compute.deallocate(vm_id)
            except azure_compute.ComputeError as e:
                log.warning("failed to deallocate %s: %s", tee["tee_id"], e)
                continue
            store.update_tee(tee["tee_id"], power_state="deallocating", health="unknown")
            log.warning("deallocating idle %s", tee["tee_id"])

    # ── Dispatch ──────────────────────────────────────────────────────────────

    def _dispatch(self, job_id: str) -> None:
        """Push one job's payload to its TEE and start it. Runs off-tick."""
        job = store.get_job(job_id)
        if job is None or job["state"] != model.KEYED:
            return
        tee = store.get_tee(job["tee_id"])
        if tee is None:
            self._requeue_or_fail(job, "assigned TEE vanished from the registry")
            return

        keys = store.get_wrapped_key(job_id, tee["tee_id"])
        if keys is None:
            self._requeue_or_fail(job, "no wrapped key for the assigned TEE")
            return
        # The TEE may have rotated its keypair between assignment and now. Its
        # new private key cannot open a blob wrapped under the old public key,
        # so pushing it would fail deep inside the enclave with a decrypt error.
        if keys["key_fingerprint"] != tee["key_fingerprint"]:
            self._requeue_or_fail(job, "TEE rotated its key after the browser wrapped for it")
            return

        client = TeeClient(tee["tee_id"], tee["base_url"])
        try:
            store.set_state(job_id, model.DISPATCHING, detail=f"pushing to {tee['tee_id']}")
        except model.IllegalTransition:
            return

        try:
            compose_url = self._compose_urls.get(job["application"])
            if not compose_url:
                raise TeeError(f"no compose URL configured for application {job['application']}")

            client.deploy(compose_url, job_id)

            if job["ingest_mode"] == model.INGEST_UPLOAD:
                self._push_payload(client, job, keys)

            client.bundle_upload(job_id, job["owner_sub"], self._build_bundle(job, keys))

            store.set_state(job_id, model.RUNNING, started_at=store.now(),
                            detail=f"running on {tee['tee_id']}")
            log.warning("dispatched job %s to %s", job_id, tee["tee_id"])
        except (TeeError, OSError) as e:
            client.upload_abort(job_id, job["owner_sub"])
            self._requeue_or_fail(store.get_job(job_id) or job, f"dispatch failed: {e}")
        finally:
            with self._dispatch_lock:
                self._dispatching.pop(job_id, None)

    def _push_payload(self, client: TeeClient, job: dict, keys: dict) -> None:
        job_id = job["job_id"]
        # Plaintext digests: what the enclave checks each chunk against after
        # decrypting, and what it rebuilds the digest root from.
        digests = store.chunk_digests(job_id)
        if len(digests) != job["chunk_count"]:
            raise TeeError(
                f"spool holds {len(digests)} of {job['chunk_count']} chunks"
            )
        if any(d is None for d in digests):
            raise TeeError(
                "some chunks have no plaintext digest; the enclave would reject them"
            )

        client.upload_init(job_id, job["owner_sub"], {
            "format": job["format"],
            "filename": job["filename"] or "dataset",
            "cipher": "AES-256-GCM",
            "key_wrap": "RSA-OAEP-SHA256",
            "total_bytes": job["total_bytes"],
            "chunk_size": job["chunk_size"],
            "total_chunks": job["chunk_count"],
            "base_iv": job["base_iv"],
            "output_base_iv": job["output_base_iv"],
            "wrapped_key": _b64(keys["wrapped_key"]),
            "output_wrapped_key": _b64(keys["output_wrapped_key"]),
        })

        for index, sha in enumerate(digests):
            client.upload_chunk(job_id, job["owner_sub"], index, sha)

        client.upload_complete(job_id, job["owner_sub"], job["chunk_digest_root"])

    def _build_bundle(self, job: dict, keys: dict) -> dict:
        """Reassemble the encrypted bundle the enclave expects.

        Shape matches what the browser posts today (see the UI's
        buildEncryptedBundle) — we are re-emitting stored ciphertext, not
        constructing anything. The enclave's decrypt path is unchanged.
        """
        payload: dict = {
            "encryptedFiles": {"config": _text(job["config_ciphertext"])},
            "wrappedKey": _b64(keys["wrapped_key"]),
        }
        if job["urls_ciphertext"]:
            payload["encryptedUrls"] = _json_text(job["urls_ciphertext"])

        # Per-run output encryption needs all THREE of outputWrappedKey,
        # outputBaseIv and runId — the enclave's decrypt_bundle checks for the
        # set, and silently falls back to the shared Key Vault Fernet key if any
        # is missing. That fallback is not a safe default here: it would encrypt
        # a user's results under a key every enclave and every other tenant's
        # job can read, which is the multi-tenancy hole this design exists to
        # close. Send all three or none.
        if keys["output_wrapped_key"] and job["output_base_iv"]:
            payload["outputWrappedKey"] = _b64(keys["output_wrapped_key"])
            payload["outputBaseIv"] = job["output_base_iv"]
            payload["runId"] = job["job_id"]
        elif keys["output_wrapped_key"]:
            log.warning(
                "job %s has an output key but no output_base_iv; the enclave would "
                "fall back to the shared dataset key, so it is being withheld",
                job["job_id"],
            )

        return {
            "version": "1.0",
            "job_id": job["job_id"],
            "encryption": {"algorithm": "Fernet", "keyWrapping": "RSA-OAEP-SHA256"},
            "payload": payload,
            "metadata": {"fileNames": {"config": "generated-config.json"}},
        }

    # ── Terminal handling ─────────────────────────────────────────────────────

    def _requeue_or_fail(self, job: dict, reason: str) -> None:
        """Send a job back to the queue, or fail it once the budget is spent.

        Requeueing is capped because the failure may be the job's fault, not the
        TEE's — a malformed payload would otherwise cycle through the whole
        fleet, taking each TEE down a deploy at a time.
        """
        job_id = job["job_id"]
        failed_tee = job["tee_id"]
        if failed_tee:
            store.release_tee(failed_tee)

        attempts = store.bump_attempts(job_id)
        if attempts >= config.MAX_ATTEMPTS:
            self._terminate(job, model.FAILED, f"{reason} (gave up after {attempts} attempts)")
            return
        try:
            store.set_state(job_id, model.QUEUED, tee_id=None, assigned_at=None,
                            key_deadline=None, detail=f"requeued: {reason}")
        except (model.IllegalTransition, KeyError):
            log.warning("could not requeue %s from %s", job_id, job["state"])
            return
        # Drop only the key for the TEE that just failed us. A job wrapped for
        # the whole fleet keeps the rest and retries elsewhere with no browser
        # involvement; a job wrapped for one TEE ends up with none, and parks in
        # ASSIGNED until its browser wraps again.
        if failed_tee:
            store.drop_wrapped_key(job_id, failed_tee)
        remaining = len(store.wrapped_key_tees(job_id))
        log.warning("requeued job %s (attempt %d, %d wrapped keys left): %s",
                    job_id, attempts, remaining, reason)

    def _terminate(self, job: dict, state: str, reason: str) -> None:
        job_id = job["job_id"]
        if job["tee_id"]:
            store.release_tee(job["tee_id"])
        try:
            store.set_state(job_id, state, error=reason, detail=reason)
        except (model.IllegalTransition, KeyError):
            return
        store.drop_wrapped_keys(job_id)
        spool.destroy(job_id)
        log.warning("job %s -> %s: %s", job_id, state, reason)

    def complete(self, job_id: str, output_url: str | None, error: str | None) -> None:
        """Handle the enclave's completion callback. Called from the request
        thread, not the tick — completion should be visible to the user
        immediately, not up to a tick later."""
        job = store.get_job(job_id)
        if job is None:
            return
        if job["state"] in model.TERMINAL:
            return
        if error:
            self._requeue_or_fail(job, f"enclave reported failure: {error}")
            return
        if job["tee_id"]:
            store.release_tee(job["tee_id"])
        try:
            store.set_state(job_id, model.COMPLETED, output_url=output_url, detail="completed")
        except (model.IllegalTransition, KeyError):
            return
        store.drop_wrapped_keys(job_id)
        spool.destroy(job_id)
        log.warning("job %s completed", job_id)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _b64(value) -> str | None:
    """Wrapped keys go into SQLite as BLOBs and onto the wire as base64."""
    import base64
    if value is None:
        return None
    if isinstance(value, str):
        return value
    return base64.b64encode(value).decode("ascii")


def _text(value) -> str | None:
    if value is None:
        return None
    return value.decode("utf-8") if isinstance(value, (bytes, bytearray)) else value


def _json_text(value):
    import json
    text = _text(value)
    if text is None:
        return None
    try:
        return json.loads(text)
    except ValueError:
        return text
