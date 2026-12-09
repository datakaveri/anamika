"""The scheduler: one thread that moves jobs through the fleet.

Runs as a single daemon thread inside the one gunicorn worker. That singleton
property is load-bearing — see the worker note in enclavemanager.service. If the
service ever needs more than one worker, the tick must move behind an advisory
lock (or the store's BEGIN IMMEDIATE claim must be extended to cover the whole
tick), or two schedulers will fight over the same idle TEE.

Each tick does five things, in this order and for a reason:

  1. reclaim   — free TEEs held by dead jobs, before anything tries to use them
  2. refresh   — update the registry so step 3 assigns against current truth
  3. assign    — hand idle TEEs to queued jobs
  4. dispatch  — attest, re-key, and push payloads to TEEs that are ready
  5. power     — start TEEs the queue needs, deallocate ones it doesn't

There is no longer an "expire" step. It existed to drop jobs whose browser never
returned with a wrapped key — a wait that cannot happen now, because the key is
wrapped for the middleware before the job is ever queued and the tab can close
immediately after upload.

Getting reclaim before assign matters: a TEE whose job died is idle, and the
queue should be able to use it in the same tick rather than waiting for the next.

Dispatch is the only slow step (it streams the whole payload). It runs in a
worker thread per job so one 100 MB push does not stall the tick loop and stop
every other job from being assigned.
"""

from __future__ import annotations

import base64
import logging
import threading
import time
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

import attest
from enclave import identity
from jobs import azure_compute, config, model, ratls, spool, store
from jobs.teeclient import (BUNDLE_WAIT_STEP, TeeClient, TeeError,
                            public_key_fingerprint)

log = logging.getLogger("scheduler")


class UnopenableKeyError(RuntimeError):
    """This job's data key cannot be opened by this middleware, ever.

    Distinct from every other dispatch failure because it is not about the
    enclave and retrying cannot help: the key was wrapped for a public key this
    middleware no longer holds, so no machine in the fleet can decrypt it.

    It happens routinely rather than exceptionally — any middleware code change
    moves PCR15, which forces a new sealed keypair, so a browser holding a cached
    /attestation from before the deploy submits a job nobody can open.
    """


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
        #: tee_id -> monotonic timestamp of the last control-plane check for a
        #: TEE we believe is powered off. Bounded by fleet size.
        self._last_power_check: dict[str, float] = {}
        #: job_id -> monotonic timestamp of last liveness poll for a RUNNING job.
        self._last_liveness: dict[str, float] = {}
        #: tee_id -> monotonic timestamp of the start request, so we don't spam
        #: the control plane while a VM boots and can tell a slow boot from one
        #: that is never going to finish. Bounded by fleet size.
        self._starting: dict[str, float] = {}
        #: tee_id -> monotonic timestamp of the last *failed* start, for the
        #: retry cooldown. Bounded by fleet size.
        self._start_failed: dict[str, float] = {}
        #: Reference values every processing enclave is checked against at
        #: dispatch: launch measurement, boot PCRs, and the PCR15 that says which
        #: enclave-manager code is running.
        #:
        #: None means hardware-only verification — genuine non-debuggable SEV-SNP
        #: with a nonce bound to this channel, but nothing proving it is *our*
        #: enclave running *our* code. attest.py warns loudly about that on every
        #: use, and ATTEST_REQUIRE_REFERENCE=1 turns it into a refusal. Publish
        #: the fleet reference values and point FLEET_REFERENCE_PATH at them to
        #: close it.
        self._reference = config.load_fleet_reference()
        from jobs.ner_power import NerPower
        self._ner_power = NerPower()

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
        self._refresh_registry()
        self._assign()
        self._dispatch_ready()
        self._manage_power()
        # 2026-11-22. Separate from the k-anon fleet and guarded on its own:
        # whatever happens here can't stop a tick from scheduling TEEs.
        self._ner_power.tick()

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

        self._sweep_unkeyed()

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
        running = store.jobs_in_state(model.RUNNING)

        # Drop the poll clock for jobs that are no longer running. Entries were
        # only ever added, one per job, for the life of the process — a slow
        # leak that a long-lived middleware turns into a dictionary of every job
        # it has ever run. Pruning here rather than at each exit point covers
        # every way a job can leave RUNNING (completion callback, failure,
        # cancellation, stall reclaim) without having to find them all.
        live = {job["job_id"] for job in running}
        for job_id in list(self._last_liveness):
            if job_id not in live:
                del self._last_liveness[job_id]

        for job in running:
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

        # Step 11 is "Secure Computation Complete" — finished, not working. It
        # used to count as alive, which turned a lost completion callback into a
        # permanent hang: the enclave sat at 11 reporting our job id, every
        # liveness poll said "alive" and reset the stall clock, and the job
        # stayed RUNNING forever with nothing left to advance it. Exactly that
        # happened when the fleet was still calling back to a middleware address
        # that no longer existed.
        #
        # Reporting it as not-alive lets the stall detector do its job. That
        # still ends in a requeue or failure rather than recovering the result —
        # the enclave has genuinely finished and its output is in blob storage —
        # but a bounded, visible failure beats a job that hangs until someone
        # notices by hand.
        return 0 < step < 11

    def _refresh_registry(self) -> None:
        now = time.monotonic()
        for tee in store.list_tees():
            tee_id = tee["tee_id"]
            if not tee["enabled"]:
                continue
            # A deallocated TEE cannot answer, and its address blackholes rather
            # than refusing: the packets go nowhere, so the connection runs the
            # full IDENTITY_TIMEOUT instead of failing fast. Polling the whole
            # powered-off fleet therefore blocked the tick — and `_assign` runs
            # in that same tick, so a job submitted while the loop was walking
            # dead addresses waited out every one of them before anything looked
            # at the queue. That is most of the delay the warm spare was
            # supposed to remove, and the spare makes it *more* likely, since it
            # keeps the fleet deliberately at one live machine and four dead
            # ones.
            #
            # Nothing is lost by skipping them. `startable_tees` still offers
            # them to `_manage_power`, and a TEE it starts moves to 'starting',
            # which is polled — so the path back into the registry is unchanged.
            if tee["power_state"] == "deallocated":
                self._reconcile_powered_off(tee, now)
                continue
            if now - self._last_poll.get(tee_id, 0) < config.IDENTITY_POLL_SECONDS:
                continue
            self._last_poll[tee_id] = now
            self._poll_tee(tee)

    def _reconcile_powered_off(self, tee: dict, now: float) -> None:
        """Notice a TEE that is running despite us believing it is not.

        Skipping the identity poll for powered-off machines is what keeps the
        tick fast, but it also means nothing observes them at all — so a VM
        started outside the scheduler stays recorded as deallocated forever:
        never polled, never assigned a job, and billing the entire time. That is
        not hypothetical; it happened the first time the fleet was powered on by
        hand for a maintenance task.

        ARM answers instead of dropping the packet, so unlike the identity poll
        this costs the tick almost nothing. Correcting the record is all that is
        needed — the normal poll path picks the machine up on the next tick and
        `_manage_power` then either uses it or trims it as surplus.
        """
        tee_id = tee["tee_id"]
        vm_id = tee["azure_vm_id"]
        if not vm_id:
            return
        # `None`, not 0, for "never checked". `time.monotonic()` is time since
        # the host booted, so shortly after a restart it is *smaller* than the
        # interval and `now - 0` compares as "checked recently" — which delayed
        # the very first reconcile by the full interval, exactly when a stale
        # registry is most likely. Observed: nothing until uptime hit 300s.
        last = self._last_power_check.get(tee_id)
        if last is not None and now - last < config.POWER_RECONCILE_SECONDS:
            return
        self._last_power_check[tee_id] = now

        actual = azure_compute.power_state(vm_id)
        if actual in ("deallocated", "unknown"):
            return
        log.warning("registry: %s is %s but was recorded deallocated", tee_id, actual)
        store.update_tee(tee_id, power_state=actual)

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
            # 'starting' is excluded because ARM lags: for the first seconds of
            # a boot it still reports the VM as deallocated, and believing that
            # marks the machine startable again and issues a second start for a
            # boot already in flight — once per poll, for the whole 60-90s.
            # `_expire_stale_starts` owns that state and reconciles it against
            # the control plane if the boot deadline passes.
            settled = tee["power_state"] not in ("deallocated", "starting")
            if tee["azure_vm_id"] and settled:
                actual = azure_compute.power_state(tee["azure_vm_id"])
                # "unknown" means ARM did not answer, not that the VM is in a
                # strange state. Writing it down would replace a state we know
                # with one we don't, on evidence that is really about the
                # control plane rather than the machine.
                if actual not in (tee["power_state"], "unknown"):
                    log.warning("registry: %s power state %s -> %s",
                                tee_id, tee["power_state"], actual)
                    store.update_tee(tee_id, power_state=actual)
            return

        self._starting.pop(tee_id, None)
        jwt_exp = int(identity.get("jwt_exp") or 0)

        # Health is reachability plus a keypair — NOT a live cached attestation.
        #
        # This used to require `jwt_exp > now`, which made sense when the browser
        # consumed enclave tokens through /fleet/keys and a stale one was
        # genuinely useless. Nothing reads that cached token any more: the
        # middleware attests each enclave *fresh*, over the RA-TLS channel it is
        # about to send the key on, at dispatch. Requiring an unexpired copy of a
        # token we will not use meant that once the fleet's tokens aged out —
        # eight hours, or one deploy, since the deploy clears jwt-response.txt —
        # every enclave went "unattested", no job could be claimed, and the
        # scheduler responded to the growing queue by starting all five machines
        # and then assigning to none of them.
        #
        # A node that answers /enclave/identity with a public key can receive a
        # dispatch. Whether it is genuinely our enclave running our code is
        # decided at dispatch by attest.verify, which fails closed.
        healthy = bool(identity.get("public_key_pem"))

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
        # `idle_since` is "free since when", and it decides which machine the
        # fleet trims first. A TEE that has just booted carries the stale value
        # from before it was powered off, which reads as the longest-idle
        # machine in the fleet — so a freshly started spare would be the first
        # one deallocated, and the fleet would power-cycle rather than settle.
        # Restart its idle clock when it comes back up.
        just_booted = tee["power_state"] != "running"
        if health == "ok" and tee["current_job_id"] is None and (
            tee["idle_since"] is None or just_booted
        ):
            store.release_tee(tee_id)

        # There is deliberately no re-attestation here.
        #
        # A refresh used to fire when the cached token neared expiry. It called
        # /enclave/jwt/fresh — TPM work on a live enclave, which on the current
        # enclave code regenerates the keypair if it finds the key files
        # missing — and then wrote health='ok', erasing the 'busy' marker set a
        # few lines above. `_assign` runs later in this same tick, so the very
        # next thing that happened was a second job being dispatched onto an
        # enclave that was still running the first.
        #
        # Its guard was `current_job_id`, which is None in exactly the case that
        # matters: a job we timed out and requeued while the enclave kept
        # working. The guard could never fire when it was needed.
        #
        # Nothing was lost by removing it. The cached token authorises nothing —
        # dispatch attests each enclave fresh over the RA-TLS channel it is
        # about to send the key on (see `_attest_and_rekey`), and /fleet/keys,
        # the one consumer that ever read the cached copy, is gone. `maa_jwt`
        # and `jwt_exp` stay in the registry as operator-visible information.

    @staticmethod
    def _enclave_busy(client: TeeClient) -> bool:
        """True while the enclave is doing work that a redeploy would destroy.

        The enclave reports progress as a step number: 0 is "Inactive" and 11 is
        the final "Secure Computation Complete". An unreadable state is treated
        as busy — failing closed costs a scheduling round, failing open costs a
        job.

        **The bundle wait is deliberately excluded, and this is not a detail.**
        The enclave only clears its state on a successful step 11 or when a new
        deploy restarts the service. So a dispatch that fails *after* deploy —
        attestation refused, bundle rejected, our process killed — leaves the
        enclave parked at the bundle wait forever: `wait_for_bundle_from_ui`
        raises after its timeout and nothing resets the step.

        Counting that as busy created a deadlock. The node reported "busy", so
        health never returned to "ok", so `claim_tee_for_job` skipped it, so it
        could never receive the deploy that would have cleared it. One failed
        dispatch removed a machine from the fleet until someone power-cycled it,
        and a job retrying across the fleet poisoned every node it touched.

        Excluding it is safe because the bundle wait is a state only *we* put
        the enclave into and only we can advance: nothing has been decrypted, no
        data key has been delivered, and there is no work to destroy. Mutual
        exclusion between jobs does not rest on this check anyway — a TEE holding
        a job is unclaimable via `current_job_id` and HOLDS_TEE regardless.
        Steps 8-10, where the enclave is actually decrypting and computing, still
        count as busy, because clobbering those would destroy real work.
        """
        try:
            step = int(client.state().get("step", 0))
        except (TeeError, TypeError, ValueError):
            return True
        if step == BUNDLE_WAIT_STEP:
            return False
        return 0 < step < 11

    def _assign(self) -> None:
        """Hand idle TEEs to queued jobs, oldest first."""
        for job in store.jobs_in_state(model.QUEUED):
            if job["wrapped_key"] is None:
                # Unrunnable, not merely unlucky: no enclave can decrypt for a
                # job with no key, so it can never be claimed. It used to hit the
                # same `break` as "no free TEE" and wedge the **entire fleet**
                # indefinitely — nothing sweeps QUEUED, so one such job stopped
                # every other user's work forever. Skip it and keep scanning.
                continue

            claim = store.claim_tee_for_job(job["job_id"])
            if claim is None:
                # Nothing free. Queue is FIFO, so stop rather than letting a
                # later job jump ahead into a TEE that frees up mid-scan.
                break
            tee_id, state = claim
            log.warning("assigned job %s -> %s (%s)", job["job_id"], tee_id, state)

    def _sweep_unkeyed(self) -> None:
        """Fail QUEUED jobs that have sat without a key past the upload TTL.

        Skipping them in `_assign` stops them blocking the queue, but nothing
        else would ever resolve them — they would accumulate as permanently
        pending rows that a user sees as "queued" forever. This is the reaper
        that was missing: QUEUED had no sweeper at all.
        """
        for job in store.jobs_stalled_in(model.QUEUED, config.UPLOAD_TTL_SECONDS):
            if job["wrapped_key"] is not None:
                continue
            self._terminate(
                job, model.FAILED,
                "no data key was ever supplied for this job, so no enclave could "
                "run it",
            )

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
        """Hold the fleet at `desired`, so a queued job never waits on a boot.

            desired = min(enabled fleet size, in_use + queued + WARM_SPARE)

        The spare is the whole point: without it the fleet scales to zero the
        moment the queue empties, and the next submission pays 60-90s of Azure
        cold boot before anything at all happens. With WARM_SPARE=0 this reduces
        to exactly the previous behaviour — start on demand, deallocate when
        idle — which is the escape hatch if a continuously running confidential
        VM is not worth the latency it buys.
        """
        self._expire_stale_starts()

        tees = [t for t in store.list_tees() if t["enabled"]]
        busy = store.busy_tee_ids()
        in_use = sum(1 for t in tees if t["tee_id"] in busy)
        queued = len(store.jobs_in_state(model.QUEUED))
        desired = min(len(tees), in_use + queued + config.WARM_SPARE)

        # Two different counts, because "powered on" and "able to take a job"
        # are not the same thing and conflating them breaks the spare in both
        # directions. Starting is driven by `ready`: a machine that is up but
        # unhealthy is not the instant capacity the spare exists to provide, so
        # we replace it. Deallocation is driven by `running`: that same machine
        # is still billing, so it must still count as surplus and get trimmed.
        # Together they self-heal — a broken TEE is first backfilled, then
        # retired as the longest-idle candidate.
        running = sum(1 for t in tees if t["power_state"] == "running")
        ready = sum(
            1 for t in tees if t["power_state"] == "running" and t["health"] == "ok"
        )
        # 'starting' is capacity already paid for and must not be ordered twice;
        # 'deallocating' is not capacity at all and must not be counted or
        # restarted until it settles.
        starting = sum(1 for t in tees if t["power_state"] == "starting")

        # Never start and deallocate in the same tick: the two are answers to
        # opposite readings of the fleet, and alternating between them is how a
        # scheduler ends up power-cycling a machine instead of using it.
        if ready + starting < desired:
            self._start_for_demand(desired - ready - starting, desired)
        else:
            self._deallocate_surplus(max(0, running - desired))

        # Independent of the capacity decision above, and deliberately outside
        # the either/or: a disabled TEE is not part of the pool `desired` sizes,
        # so powering it off is never the deallocate half of a flip-flop. Gating
        # it on the trim branch would leave a machine that was taken out of the
        # fleet running and billing for as long as the fleet is below target.
        self._deallocate_disabled()

    def _expire_stale_starts(self) -> None:
        """Stop counting boots that are never going to finish.

        `_starting` was only ever cleared by a *successful* identity poll, so a
        VM that failed to come up occupied a slot in the desired-capacity sum
        permanently: the fleet ran one machine short, silently, with no error
        anywhere. The recorded timestamp existed for this and was never read.

        Also adopts any TEE the database says is 'starting' but that this
        process has no clock for — a restart mid-boot would otherwise leave a
        row nothing can ever move out of 'starting'.
        """
        now = time.monotonic()
        for tee in store.list_tees():
            tee_id = tee["tee_id"]
            if tee["power_state"] != "starting":
                self._starting.pop(tee_id, None)
                continue

            began = self._starting.setdefault(tee_id, now)
            if now - began < config.BOOT_DEADLINE_SECONDS:
                continue

            self._starting.pop(tee_id, None)
            # Treat a boot that timed out as a start that failed, so the next
            # attempt prefers a different machine. Without this the same VM is
            # picked again the moment it is marked startable, and a genuinely
            # broken one is retried forever while healthy ones sit powered off.
            self._start_failed[tee_id] = now
            vm_id = tee["azure_vm_id"]
            actual = azure_compute.power_state(vm_id) if vm_id else "unknown"
            log.warning(
                "boot deadline: %s still not answering %ds after start (ARM: %s)",
                tee_id, config.BOOT_DEADLINE_SECONDS, actual,
            )
            # 'unknown' is startable, so a TEE whose state we cannot read is
            # retried rather than stranded.
            store.update_tee(tee_id, power_state=actual, health="unreachable")

    def _start_for_demand(self, count: int, desired: int) -> None:
        candidates = [t for t in store.startable_tees() if t["azure_vm_id"]]
        now = time.monotonic()
        started = 0
        for tee in candidates:
            if started >= count:
                return
            tee_id = tee["tee_id"]
            failed_at = self._start_failed.get(tee_id)
            if failed_at is not None and now - failed_at < config.START_RETRY_SECONDS:
                continue
            try:
                azure_compute.start(tee["azure_vm_id"])
            except azure_compute.ComputeError as e:
                # Back off rather than re-POSTing on the next tick two seconds
                # from now. A start that fails once usually fails for a reason
                # that outlives one tick.
                self._start_failed[tee_id] = now
                log.warning("failed to start %s: %s", tee_id, e)
                continue
            self._start_failed.pop(tee_id, None)
            self._starting[tee_id] = now
            store.update_tee(tee_id, power_state="starting")
            started += 1
            log.warning("starting %s (fleet target %d running)", tee_id, desired)

    def _deallocate_surplus(self, surplus: int) -> None:
        """Power off the longest-idle enabled TEEs beyond what the fleet needs."""
        candidates = self._idle_candidates(enabled=True)[:max(0, surplus)]
        self._power_off(candidates, "surplus to a fleet target")

    def _deallocate_disabled(self) -> None:
        """Power off idle TEEs that have been taken out of the fleet."""
        self._power_off(self._idle_candidates(enabled=False), "disabled")

    def _idle_candidates(self, *, enabled: bool) -> list[dict]:
        """Idle TEEs we can actually act on, longest-idle first.

        Machines with no `azure_vm_id` are dropped here rather than skipped in
        the loop: a dev or mock TEE has no control plane to talk to, and letting
        one occupy a slot in the surplus count means a real machine that should
        have been powered off stays up instead.
        """
        return [
            t for t in store.idle_tees(config.IDLE_DEALLOCATE_SECONDS)
            if bool(t["enabled"]) is enabled and t["azure_vm_id"]
        ]

    def _power_off(self, tees: list[dict], reason: str) -> None:
        for tee in tees:
            try:
                azure_compute.deallocate(tee["azure_vm_id"])
            except azure_compute.ComputeError as e:
                log.warning("failed to deallocate %s: %s", tee["tee_id"], e)
                continue
            store.update_tee(tee["tee_id"], power_state="deallocating", health="unknown")
            log.warning("deallocating idle %s (%s)", tee["tee_id"], reason)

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

        stored = store.get_wrapped_key(job_id)
        if stored is None:
            self._requeue_or_fail(job, "job has no wrapped key")
            return

        client = TeeClient(tee["tee_id"], tee["base_url"])
        try:
            store.set_state(job_id, model.DISPATCHING, detail=f"pushing to {tee['tee_id']}")
        except model.IllegalTransition:
            # Returning here used to skip the try/finally below, leaking this
            # job's entry in _dispatching forever.
            with self._dispatch_lock:
                self._dispatching.pop(job_id, None)
            return

        try:
            compose_url = self._compose_urls.get(job["application"])
            if not compose_url:
                raise TeeError(f"no compose URL configured for application {job['application']}")

            client.deploy(compose_url, job_id)

            # Wait for the deploy to actually get somewhere before attesting.
            #
            # `deploy` returns in milliseconds — it Popens deploy_enclave.py and
            # answers "execution has started". The enclave then mints its per-run
            # keypair at step 2 and blocks for the bundle at step 7. Attesting
            # against the few-millisecond-old state captures the *previous* run's
            # key, which deploy is in the middle of replacing, so the enclave gets
            # a bundle it cannot decrypt and answers a bare 400.
            #
            # Moving the attestation after the deploy call was necessary and not
            # sufficient: "after the call returns" and "after the work finishes"
            # are different things when the call is asynchronous.
            client.wait_until_ready_for_bundle(job_id)

            # Now the key we wrap for is the key the enclave is holding. This is
            # also the stronger place to attest: the deploy has extended the
            # application image digest into PCR11, so a token minted here
            # describes the enclave *with this job's image loaded*, where one
            # minted earlier could only describe the machine before it.
            keys = self._attest_and_rekey(tee, stored)

            if job["ingest_mode"] == model.INGEST_UPLOAD:
                self._push_payload(client, job, keys)

            client.bundle_upload(job_id, job["owner_sub"], self._build_bundle(job, keys))

            store.set_state(job_id, model.RUNNING, started_at=store.now(),
                            detail=f"running on {tee['tee_id']}")
            log.warning("dispatched job %s to %s", job_id, tee["tee_id"])
        except UnopenableKeyError as e:
            # Terminal, not retryable. No enclave can open this key, so cycling
            # the fleet would burn three attempts and report a misleading
            # "dispatch failed" while poisoning three machines on the way.
            client.upload_abort(job_id, job["owner_sub"])
            self._terminate(store.get_job(job_id) or job, model.FAILED, str(e))
        except (TeeError, OSError, ratls.RaTlsError) as e:
            # RaTlsError included deliberately: attestation now happens inside
            # this block, and it must fail closed like any other dispatch
            # failure — requeue onto a different machine, never send the key.
            client.upload_abort(job_id, job["owner_sub"])
            self._requeue_or_fail(store.get_job(job_id) or job, f"dispatch failed: {e}")
        except Exception as e:
            # Nothing may escape this thread. An unhandled exception here does
            # not merely fail the job — it kills the worker silently and leaves
            # the job in DISPATCHING holding its TEE for the full stall window,
            # which is how a plain ValueError from an unwrap cost an hour of
            # fleet capacity and gave the user no reason why.
            log.exception("unexpected dispatch failure for %s", job_id)
            client.upload_abort(job_id, job["owner_sub"])
            self._requeue_or_fail(store.get_job(job_id) or job,
                                  f"dispatch failed unexpectedly: {type(e).__name__}: {e}")
        finally:
            with self._dispatch_lock:
                self._dispatching.pop(job_id, None)

    def _attest_and_rekey(self, tee: dict, stored: dict) -> dict:
        """Attest the enclave over RA-TLS, then re-key this job's data for it.

        This is where the middleware's new power is exercised and immediately
        given up again. It:

          1. opens RA-TLS to the enclave and verifies a *fresh* attestation
             minted for this exact TLS channel (jobs/ratls.py explains why the
             nonce is derived from the channel rather than chosen in advance);
          2. unwraps the job's keys with the middleware's own sealed private key;
          3. re-wraps them under the public key that came from *inside* the
             verified token — never from the registry, never from config;
          4. zeroises the plaintext.

        **Why re-wrap rather than deposit in the clear over the channel.** The
        RA-TLS listener accepts a plaintext key (POST /enclave/key) and that path
        is built and proven. But the enclave's existing data path —
        `upload_init` and `decrypt_bundle` — both expect RSA-OAEP ciphertext, and
        rewriting those decrypt paths is a change to the code that handles user
        data on five machines. Re-wrapping under the freshly attested key gives
        exactly the same security property, because the key it wraps to came out
        of a token bound to this channel: an impostor cannot substitute its own
        key without failing the attestation. It costs one RSA operation and
        touches no enclave decrypt code.

        The plaintext keys exist in this process only between steps 2 and 4.
        They are never written to disk and never logged.
        """
        host = urlparse(tee["base_url"]).hostname
        if not host:
            raise TeeError(f"cannot parse a host out of {tee['base_url']!r}")

        conn, binding = ratls.open_channel(host, config.RATLS_PORT)
        try:
            verified = ratls.attest_channel(
                conn, host, binding,
                lambda token, *, nonce: attest.verify(token, self._reference, nonce=nonce),
            )
        finally:
            ratls._close(conn)

        data_key = output_key = None
        try:
            try:
                data_key = identity.unwrap(stored["wrapped_key"])
            except Exception as e:
                raise UnopenableKeyError(
                    "this job's data key was wrapped for a different middleware "
                    "key and cannot be opened. Reload the page so the browser "
                    "fetches the current attestation, then submit the job again."
                ) from e

            rewrapped = {
                "wrapped_key": _rsa_wrap(verified.public_key, data_key),
                "output_wrapped_key": None,
                "key_fingerprint": _fingerprint(verified.public_key),
            }
            if stored["output_wrapped_key"]:
                output_key = identity.unwrap(stored["output_wrapped_key"])
                rewrapped["output_wrapped_key"] = _rsa_wrap(verified.public_key, output_key)
            return rewrapped
        finally:
            # Best effort: Python cannot reliably scrub an immutable bytes
            # object, so this drops the references and lets them be collected
            # rather than leaving them bound for the life of the request.
            del data_key, output_key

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
            "metadata": {"fileNames": {"config": _config_filename(job["application"])}},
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
                            detail=f"requeued: {reason}")
        except (model.IllegalTransition, KeyError):
            log.warning("could not requeue %s from %s", job_id, job["state"])
            return
        # The wrapped key is deliberately kept. It is wrapped for the middleware,
        # not for the TEE that just failed, so it remains valid for whichever
        # machine picks the job up next — which is what lets a retry happen with
        # the user's tab long since closed. Under the old design this is where a
        # per-TEE key had to be discarded, and a job could run out of keys
        # entirely and strand.
        log.warning("requeued job %s (attempt %d): %s", job_id, attempts, reason)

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

    def complete(self, job_id: str, output_url: str | None, error: str | None,
                 result: object | None = None) -> None:
        """Handle the enclave's completion callback. Called from the request
        thread, not the tick — completion should be visible to the user
        immediately, not up to a tick later.

        `result` is the enclave's own status payload. This callback is the last
        moment it exists anywhere reachable: it lives in status.json on a machine
        the scheduler deallocates minutes later, and it carries everything the
        result view needs that `output_url` does not. Stored before the state
        change so a reader that sees COMPLETED always finds the result with it.
        """
        job = store.get_job(job_id)
        if job is None:
            return
        if job["state"] in model.TERMINAL:
            return
        # Stored even on the failure path: a failed run's status explains *why*,
        # and that is worth more to the user than the bare error string.
        if result is not None:
            store.put_result(job_id, result)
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


def _rsa_wrap(public_key_b64: str, plaintext: bytes) -> bytes:
    """RSA-OAEP-SHA256 wrap under a key taken from a verified attestation.

    `public_key_b64` must be `attest.verify(...).public_key` — bare base64 DER
    SubjectPublicKeyInfo from inside a signed token. Passing a key from the TEE
    registry here would defeat the point: the registry is our own cache, and
    anything that can poison it could substitute a key it holds the private half
    of.
    """
    key = serialization.load_der_public_key(base64.b64decode(public_key_b64))
    return key.encrypt(
        plaintext,
        padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()),
                     algorithm=hashes.SHA256(), label=None),
    )


#: The enclave identifies an image job by the *name* of the config file, because
#: skald-image's pipeline_config.json carries no "format" key of its own — the
#: reserved filename is the only signal (see read_output_format in the enclave's
#: Fetch_data/fetch_data.py).
#:
#: This used to be hardcoded to "generated-config.json" for every application,
#: which destroyed that signal in transit: an image job arrived looking like a
#: CSV job, the enclave appended ".csv" to a PNG, and skald-image exited 1 with
#: "No files found in output directory" — a message that says nothing about a
#: filename three steps upstream.
CONFIG_FILENAMES = {
    "skald_image": "pipeline_config.json",
}
DEFAULT_CONFIG_FILENAME = "generated-config.json"


def _config_filename(application: str) -> str:
    """What the enclave should call this job's config file."""
    return CONFIG_FILENAMES.get(application, DEFAULT_CONFIG_FILENAME)


def _fingerprint(public_key_b64: str) -> str:
    """Kept as a name, not an implementation.

    This was a third hand-rolled SHA-256-over-the-DER, with no base64 validation
    and no PEM handling — so a key that arrived armoured would have hashed the
    armour and produced a fingerprint matching nothing, silently. Both forms
    circulate here (the browser re-armours what it reads out of the attestation
    token), which is exactly why `public_key_fingerprint` accepts either.
    """
    return public_key_fingerprint(public_key_b64)
