"""End-to-end scheduler tests against mock enclaves.

Run:  .venv/bin/python -m unittest discover -s tests -v

These cover the properties the fleet design depends on and that are expensive to
discover in production: one job per TEE, FIFO order, durability across a
restart, requeue on failure with a cap, TEE release on expiry, and refusal to
dispatch a key wrapped for a rotated keypair.

No Azure, no CVM, no real crypto — see tests/mock_enclave.py for what is faked
and why.
"""

from __future__ import annotations

import base64
import hashlib
import io
import os
import shutil
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

_TMP = tempfile.mkdtemp(prefix="p3dx-buffer-test-")
os.environ.setdefault("JOB_DB_PATH", os.path.join(_TMP, "jobs.db"))
os.environ.setdefault("JOB_SPOOL_ROOT", os.path.join(_TMP, "spool"))
os.environ.setdefault("AZURE_COMPUTE_DRY_RUN", "1")
os.environ.setdefault("TEE_CALLBACK_SECRET", "test-secret")
os.environ.setdefault("FLEET_CONFIG_PATH", os.path.join(_TMP, "fleet.json"))

from flask import Flask  # noqa: E402

from jobs import azure_compute, config, model, spool, store  # noqa: E402
from jobs.scheduler import Scheduler  # noqa: E402
from jobs.teeclient import public_key_fingerprint  # noqa: E402
from routes.jobs import register_job_routes  # noqa: E402
from tests.mock_enclave import MockEnclave  # noqa: E402

COMPOSE_URLS = {app: f"https://example.invalid/{app}/docker-compose.yml"
                for app in model.APPLICATIONS}

#: An unsigned token whose payload names a sub. Valid input for the current
#: unverified decoder; see auth.py for why that is temporary.
def token_for(sub: str) -> str:
    payload = base64.urlsafe_b64encode(f'{{"sub":"{sub}"}}'.encode()).decode().rstrip("=")
    return f"e30.{payload}.sig"


def auth_headers(sub: str) -> dict:
    return {"Authorization": f"Bearer {token_for(sub)}"}


class SchedulerTestCase(unittest.TestCase):
    """Fresh database, spool, and fleet per test."""

    n_tees = 2
    fail_modes: dict[str, str] = {}
    run_seconds = 0.05

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="p3dx-case-")
        store.DB_PATH = os.path.join(self.tmp, "jobs.db")
        spool.SPOOL_ROOT = os.path.join(self.tmp, "spool")
        # store keeps one connection per thread; drop this thread's so the new
        # DB_PATH takes effect rather than reusing the previous case's handle.
        store._local.__dict__.clear()
        # Reset every tunable a test might have moved — config is module state
        # and unittest gives no isolation for it.
        config.KEY_TTL_SECONDS = 600
        config.MAX_ATTEMPTS = 3
        config.TICK_SECONDS = 0.05
        config.IDENTITY_POLL_SECONDS = 0
        config.IDLE_DEALLOCATE_SECONDS = 10_000  # never deallocate mid-test
        config.JOB_POLL_SECONDS = 300
        config.JOB_STALL_SECONDS = 3600
        config.JOB_MAX_RUNTIME_SECONDS = 0
        config.UPLOAD_TTL_SECONDS = 1800

        self.app = Flask(__name__)
        self.app.config["TESTING"] = True
        self.scheduler = Scheduler(COMPOSE_URLS)
        register_job_routes(self.app, self.scheduler)
        self.client = self.app.test_client()

        callback_url = None  # set after the test server exists; see _serve_callbacks
        self.mocks = []
        for i in range(self.n_tees):
            tee_id = f"tee-{i + 1}"
            mock = MockEnclave(
                tee_id,
                fail_mode=self.fail_modes.get(tee_id),
                callback_url=callback_url,
                run_seconds=self.run_seconds,
            ).start()
            self.mocks.append(mock)

        store.init_db()
        spool.ensure_root()
        for mock in self.mocks:
            store.upsert_tee(mock.tee_id, mock.base_url, azure_vm_id=None)

    def tearDown(self):
        self.scheduler.stop()
        for mock in self.mocks:
            mock.stop()
        store._local.__dict__.clear()
        shutil.rmtree(self.tmp, ignore_errors=True)

    # ── Helpers ───────────────────────────────────────────────────────────────

    def pump(self, ticks: int = 1) -> None:
        """Run the scheduler synchronously. Deterministic, unlike sleeping and
        hoping the background thread got there."""
        for _ in range(ticks):
            self.scheduler.tick()

    def settle(self, predicate, ticks: int = 200, delay: float = 0.01) -> bool:
        """Tick until `predicate` holds. Dispatch happens on worker threads, so
        the loop needs both ticks and a little wall clock."""
        for _ in range(ticks):
            self.scheduler.tick()
            if predicate():
                return True
            time.sleep(delay)
        return predicate()

    def create_job(self, sub: str = "user-a", ingest_mode: str = model.INGEST_BLOB,
                   fmt: str = "csv") -> str:
        body = {
            "application": "skald",
            "ingest_mode": ingest_mode,
            "config_ciphertext": "gAAAAA-fake-fernet-token",
            "urls_ciphertext": '{"blobUrl": "gAAAAA-fake"}',
            "base_iv": base64.b64encode(b"\x00" * 12).decode(),
            "output_base_iv": base64.b64encode(b"\x01" * 12).decode(),
        }
        if ingest_mode == model.INGEST_UPLOAD:
            body["format"] = fmt
        resp = self.client.post("/jobs", json=body, headers=auth_headers(sub))
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        return resp.get_json()["job_id"]

    def upload(self, job_id: str, sub: str, payload: bytes, chunk_size: int) -> None:
        chunks = [payload[i:i + chunk_size] for i in range(0, len(payload), chunk_size)]
        resp = self.client.post(
            f"/jobs/{job_id}/upload/init",
            json={"total_bytes": len(payload), "chunk_size": chunk_size,
                  "total_chunks": len(chunks), "filename": "data.csv"},
            headers=auth_headers(sub),
        )
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        for index, chunk in enumerate(chunks):
            # Two digests: the buffer verifies the ciphertext one, the enclave
            # verifies the plaintext one after decrypting. These fixtures do not
            # actually encrypt, so both are the same bytes here.
            resp = self.client.put(
                f"/jobs/{job_id}/upload/chunk/{index}",
                data=chunk,
                headers={**auth_headers(sub),
                         "X-Chunk-SHA256": hashlib.sha256(chunk).hexdigest(),
                         "X-Chunk-Plaintext-SHA256": hashlib.sha256(chunk).hexdigest()},
            )
            self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))
        resp = self.client.post(f"/jobs/{job_id}/upload/complete", json={},
                                headers=auth_headers(sub))
        self.assertEqual(resp.status_code, 200, resp.get_data(as_text=True))

    def supply_key(self, job_id: str, sub: str = "user-a", expect: int = 200) -> None:
        resp = self.client.get(f"/jobs/{job_id}", headers=auth_headers(sub))
        assignment = resp.get_json().get("assignment")
        self.assertIsNotNone(assignment, f"job {job_id} is not ASSIGNED: {resp.get_json()}")
        resp = self.client.post(
            f"/jobs/{job_id}/key",
            json={
                "tee_id": assignment["tee_id"],
                "key_fingerprint": assignment["key_fingerprint"],
                "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
                "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
            },
            headers=auth_headers(sub),
        )
        self.assertEqual(resp.status_code, expect, resp.get_data(as_text=True))

    def state_of(self, job_id: str) -> str:
        return store.get_job(job_id)["state"]

    def mocks_completed(self) -> set[str]:
        """Jobs every mock enclave has finished executing."""
        return {job_id for mock in self.mocks for job_id in mock.completed}


class TestFingerprint(unittest.TestCase):
    def test_pem_and_bare_base64_agree(self):
        """The enclave puts a bare base64 key in its attestation payload; the
        browser re-armours it as PEM. Both must fingerprint the same or a
        wrapped key looks stale the moment it arrives."""
        der = bytes(range(256)) * 2
        body = base64.b64encode(der).decode()
        pem = "-----BEGIN PUBLIC KEY-----\n" + "\n".join(
            body[i:i + 64] for i in range(0, len(body), 64)
        ) + "\n-----END PUBLIC KEY-----\n"
        self.assertEqual(public_key_fingerprint(pem), public_key_fingerprint(body))
        self.assertEqual(public_key_fingerprint(pem), hashlib.sha256(der).hexdigest())

    def test_rejects_garbage(self):
        with self.assertRaises(ValueError):
            public_key_fingerprint("not base64 at all !!!")


class TestQueueing(SchedulerTestCase):
    n_tees = 2

    def test_more_jobs_than_tees_queue_and_all_complete(self):
        """The core property: 5 jobs across 2 TEEs run 2 at a time and all
        finish, with no TEE ever holding two jobs at once."""
        for mock in self.mocks:
            mock.callback_url = None  # drive completion manually, below
        job_ids = [self.create_job(f"user-{i}") for i in range(5)]

        self.pump(3)
        assigned = [j for j in job_ids if self.state_of(j) == model.ASSIGNED]
        self.assertEqual(len(assigned), 2, "exactly one job per TEE should be assigned")
        self.assertEqual(
            sum(1 for j in job_ids if self.state_of(j) == model.QUEUED), 3
        )

        # FIFO: the two oldest jobs are the ones that got TEEs.
        self.assertEqual(assigned, job_ids[:2])

        completed = []
        for _ in range(10):
            for job_id in job_ids:
                if self.state_of(job_id) == model.ASSIGNED:
                    self.supply_key(job_id, store.get_job(job_id)["owner_sub"])
            self.settle(lambda: any(self.state_of(j) == model.RUNNING for j in job_ids))
            for job_id in job_ids:
                if self.state_of(job_id) != model.RUNNING:
                    continue
                # Wait for the mock to actually finish before signalling
                # completion. Completing early would free the TEE while the
                # enclave is still executing — which is exactly the situation
                # the scheduler's busy check exists to refuse.
                self.settle(lambda jid=job_id: jid in self.mocks_completed())
                self.scheduler.complete(job_id, "https://example.invalid/out.enc", None)
                completed.append(job_id)
            self.pump(3)
            if len(completed) == len(job_ids):
                break

        self.assertEqual(len(completed), 5, f"states: {[self.state_of(j) for j in job_ids]}")
        for mock in self.mocks:
            self.assertLessEqual(mock.max_concurrent_jobs, 1,
                                 f"{mock.tee_id} ran concurrent jobs")

    def test_queue_position_is_reported(self):
        ids = [self.create_job(f"user-{i}") for i in range(4)]
        self.pump(3)
        queued = [j for j in ids if self.state_of(j) == model.QUEUED]
        positions = []
        for job_id in queued:
            body = self.client.get(f"/jobs/{job_id}",
                                   headers=auth_headers(store.get_job(job_id)["owner_sub"])
                                   ).get_json()
            positions.append(body["queue_position"])
        self.assertEqual(positions, sorted(positions))
        self.assertEqual(positions[0], 1)


class TestUploadPath(SchedulerTestCase):
    n_tees = 1

    def test_chunks_are_spooled_then_pushed_to_the_assigned_tee(self):
        mock = self.mocks[0]
        mock.callback_url = None
        job_id = self.create_job("user-a", model.INGEST_UPLOAD)
        payload = os.urandom(5000)
        self.upload(job_id, "user-a", payload, chunk_size=2048)

        self.assertEqual(self.state_of(job_id), model.QUEUED)
        # Ciphertext is on our disk, not the enclave's, while it waits.
        self.assertTrue(spool.has_chunk(job_id, 0))
        self.assertEqual(store.spooled_bytes(job_id), len(payload))
        self.assertEqual(mock.uploads, {})

        self.pump(3)
        self.supply_key(job_id)
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        f"job stuck in {self.state_of(job_id)}: "
                        f"{store.list_events(job_id)[-3:]}")

        session = mock.uploads[job_id]
        self.assertEqual(sum(session["chunks"].values()), len(payload))
        self.assertEqual(session["init"]["session_id"], job_id,
                         "enclave must adopt job_id as the AAD session id")
        self.assertEqual(session["digest_root"], store.get_job(job_id)["chunk_digest_root"])

    def test_digest_root_matches_the_enclave_algorithm(self):
        """SHA-256 over concatenated raw per-chunk digests, index order — the
        same construction as chunk_digest_root() in the enclave."""
        job_id = self.create_job("user-a", model.INGEST_UPLOAD)
        payload = os.urandom(3000)
        chunk_size = 1024
        self.upload(job_id, "user-a", payload, chunk_size=chunk_size)

        chunks = [payload[i:i + chunk_size] for i in range(0, len(payload), chunk_size)]
        expected = hashlib.sha256(
            b"".join(hashlib.sha256(c).digest() for c in chunks)
        ).hexdigest()
        self.assertEqual(store.get_job(job_id)["chunk_digest_root"], expected)

    def test_corrupt_chunk_is_rejected_and_not_committed(self):
        job_id = self.create_job("user-a", model.INGEST_UPLOAD)
        self.client.post(
            f"/jobs/{job_id}/upload/init",
            json={"total_bytes": 100, "chunk_size": 100, "total_chunks": 1},
            headers=auth_headers("user-a"),
        )
        resp = self.client.put(
            f"/jobs/{job_id}/upload/chunk/0",
            data=b"x" * 100,
            headers={**auth_headers("user-a"), "X-Chunk-SHA256": "00" * 32},
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(spool.has_chunk(job_id, 0),
                         "a chunk that failed its digest must not be committed")

    def test_complete_rejects_missing_chunks(self):
        job_id = self.create_job("user-a", model.INGEST_UPLOAD)
        self.client.post(
            f"/jobs/{job_id}/upload/init",
            json={"total_bytes": 200, "chunk_size": 100, "total_chunks": 2},
            headers=auth_headers("user-a"),
        )
        chunk = b"y" * 100
        self.client.put(f"/jobs/{job_id}/upload/chunk/0", data=chunk,
                        headers={**auth_headers("user-a"),
                                 "X-Chunk-SHA256": hashlib.sha256(chunk).hexdigest()})
        resp = self.client.post(f"/jobs/{job_id}/upload/complete", json={},
                                headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 409)
        self.assertIn("Missing chunks", resp.get_json()["description"])


class TestWrapAtSubmit(SchedulerTestCase):
    """Wrapping for the whole fleet up front means the browser is never needed
    again after submit — the tab can close during the queue wait."""

    n_tees = 3

    def fleet_keys(self, sub: str = "user-a") -> list[dict]:
        resp = self.client.get("/fleet/keys", headers=auth_headers(sub))
        self.assertEqual(resp.status_code, 200)
        return resp.get_json()["tees"]

    def wrapped_for_all(self, sub: str = "user-a") -> dict:
        """What the browser would send: one wrapped key per attested TEE."""
        return {
            tee["tee_id"]: {
                "key_fingerprint": tee["key_fingerprint"],
                "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
                "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
            }
            for tee in self.fleet_keys(sub)
        }

    def submit(self, sub: str = "user-a", wrapped_keys: dict | None = None) -> str:
        body = {
            "application": "skald",
            "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake-fernet-token",
            "wrapped_keys": self.wrapped_for_all(sub) if wrapped_keys is None else wrapped_keys,
        }
        resp = self.client.post("/jobs", json=body, headers=auth_headers(sub))
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        return resp.get_json()["job_id"]

    def test_fleet_keys_carry_the_attestation_token(self):
        """The client must be able to verify each key against its own token
        rather than trusting this service to hand out honest keys."""
        self.pump(2)
        keys = self.fleet_keys()
        self.assertEqual(len(keys), 3)
        for entry in keys:
            self.assertTrue(entry["public_key_pem"])
            self.assertTrue(entry["maa_jwt"], "a key without its token is unverifiable")
            self.assertGreater(entry["jwt_exp"], store.now())

    def test_prewrapped_job_skips_assigned_entirely(self):
        self.pump(2)
        job_id = self.submit()
        self.assertEqual(len(store.wrapped_key_tees(job_id)), 3)

        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        f"stuck in {self.state_of(job_id)}")
        states = [e["state"] for e in store.list_events(job_id)]
        self.assertNotIn(model.ASSIGNED, states,
                         "a pre-wrapped job must never wait on the browser")
        self.assertIn(model.KEYED, states)

    def test_queued_prewrapped_job_runs_with_no_further_client_contact(self):
        """The whole point: submit four jobs to three TEEs, never touch the API
        again, and watch all four finish."""
        self.pump(2)
        job_ids = [self.submit(f"user-{i}") for i in range(4)]

        self.settle(lambda: sum(1 for j in job_ids
                                if self.state_of(j) == model.RUNNING) >= 3)
        self.assertEqual(sum(1 for j in job_ids if self.state_of(j) == model.QUEUED), 1)

        for _ in range(20):
            for job_id in job_ids:
                if self.state_of(job_id) == model.RUNNING and job_id in self.mocks_completed():
                    self.scheduler.complete(job_id, "https://example.invalid/o.enc", None)
            self.pump(2)
            time.sleep(0.02)
            if all(self.state_of(j) == model.COMPLETED for j in job_ids):
                break

        self.assertTrue(all(self.state_of(j) == model.COMPLETED for j in job_ids),
                        f"states: {[self.state_of(j) for j in job_ids]}")

    def test_requeue_keeps_keys_for_the_other_tees(self):
        """A failure on one TEE must not strand a job whose browser has closed —
        it should retry on a TEE it is still wrapped for."""
        self.pump(2)
        job_id = self.submit()
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)

        failed_tee = store.get_job(job_id)["tee_id"]
        self.scheduler._requeue_or_fail(store.get_job(job_id), "simulated failure")

        remaining = store.wrapped_key_tees(job_id)
        self.assertNotIn(failed_tee, remaining)
        self.assertEqual(len(remaining), 2)
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        "should have retried on another TEE without the browser")
        self.assertNotEqual(store.get_job(job_id)["tee_id"], failed_tee)

    def test_rotated_tee_is_skipped_not_dispatched_to(self):
        self.pump(2)
        job_id = self.submit()

        # Rotate one TEE and confirm the job lands on one of the others.
        self.mocks[0].rotate_key()
        self.pump(2)
        self.settle(lambda: self.state_of(job_id) in (model.RUNNING, model.KEYED))
        self.assertNotEqual(store.get_job(job_id)["tee_id"], "tee-1")

    def test_keys_for_unknown_tees_are_rejected(self):
        self.pump(2)
        resp = self.client.post("/jobs", json={
            "application": "skald",
            "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake",
            "wrapped_keys": {"tee-99": {
                "wrapped_key": base64.b64encode(b"\x00" * 256).decode()}},
        }, headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 409)
        self.assertIn("Re-fetch", resp.get_json()["description"])

    def test_wrong_sized_key_is_rejected_at_submit(self):
        self.pump(2)
        keys = self.wrapped_for_all()
        first = sorted(keys)[0]
        keys[first]["wrapped_key"] = base64.b64encode(b"\x00" * 16).decode()
        resp = self.client.post("/jobs", json={
            "application": "skald", "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake", "wrapped_keys": keys,
        }, headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 400)


class TestOwnership(SchedulerTestCase):
    n_tees = 1

    def test_another_user_cannot_read_or_cancel_a_job(self):
        job_id = self.create_job("user-a")
        for method in (self.client.get, self.client.delete):
            resp = method(f"/jobs/{job_id}", headers=auth_headers("user-b"))
            self.assertEqual(resp.status_code, 404,
                             "a foreign job must be indistinguishable from a missing one")
        self.assertEqual(
            self.client.get(f"/jobs/{job_id}", headers=auth_headers("user-a")).status_code, 200
        )

    def test_unauthenticated_requests_are_rejected(self):
        job_id = self.create_job("user-a")
        self.assertEqual(self.client.get(f"/jobs/{job_id}").status_code, 401)
        self.assertEqual(self.client.get("/jobs").status_code, 401)
        self.assertEqual(self.client.post("/jobs", json={}).status_code, 401)

    def test_list_jobs_is_scoped_to_the_owner(self):
        mine = self.create_job("user-a")
        theirs = self.create_job("user-b")
        listed = self.client.get("/jobs", headers=auth_headers("user-a")).get_json()["jobs"]
        ids = {j["job_id"] for j in listed}
        self.assertIn(mine, ids)
        self.assertNotIn(theirs, ids)


class TestKeyHandoff(SchedulerTestCase):
    n_tees = 1

    def test_key_rejected_before_assignment(self):
        job_id = self.create_job("user-a")
        resp = self.client.post(
            f"/jobs/{job_id}/key",
            json={"tee_id": "tee-1", "wrapped_key": base64.b64encode(b"\x00" * 256).decode()},
            headers=auth_headers("user-a"),
        )
        self.assertEqual(resp.status_code, 409)

    def test_key_for_the_wrong_tee_is_rejected(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        resp = self.client.post(
            f"/jobs/{job_id}/key",
            json={"tee_id": "tee-99",
                  "wrapped_key": base64.b64encode(b"\x00" * 256).decode()},
            headers=auth_headers("user-a"),
        )
        self.assertEqual(resp.status_code, 409)

    def test_wrong_sized_wrapped_key_is_rejected(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        assignment = self.client.get(f"/jobs/{job_id}", headers=auth_headers("user-a")
                                     ).get_json()["assignment"]
        resp = self.client.post(
            f"/jobs/{job_id}/key",
            json={"tee_id": assignment["tee_id"],
                  "wrapped_key": base64.b64encode(b"\x00" * 32).decode()},
            headers=auth_headers("user-a"),
        )
        self.assertEqual(resp.status_code, 400)

    def test_rotated_key_blocks_dispatch_and_requeues(self):
        """A TEE that rotates between wrap and dispatch cannot open the blob, so
        the job must go back to the queue rather than fail inside the enclave."""
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.assertEqual(self.state_of(job_id), model.KEYED)

        self.mocks[0].rotate_key()
        self.pump(2)  # registry picks up the new fingerprint
        self.settle(lambda: self.state_of(job_id) in (model.QUEUED, model.FAILED))

        events = " ".join(e["detail"] or "" for e in store.list_events(job_id))
        self.assertIn("rotated", events)
        self.assertEqual(store.get_wrapped_key(job_id, "tee-1"), None,
                         "a wrapped key for a rotated keypair must not linger")

    def test_expiry_releases_the_tee(self):
        """A closed tab must not hold a confidential VM forever."""
        job_id = self.create_job("user-a")
        self.pump(3)
        self.assertEqual(self.state_of(job_id), model.ASSIGNED)

        store.set_fields(job_id, key_deadline=store.now() - 1)
        self.pump(2)
        self.assertEqual(self.state_of(job_id), model.EXPIRED)

        # The freed TEE goes straight to the next job.
        next_job = self.create_job("user-b")
        self.pump(3)
        self.assertEqual(self.state_of(next_job), model.ASSIGNED)


class TestFailureHandling(SchedulerTestCase):
    n_tees = 1
    fail_modes = {"tee-1": "deploy"}

    def test_dispatch_failure_requeues_until_the_cap(self):
        """Each failed dispatch drops the wrapped key, so the browser must wrap
        again before the next attempt — model that here rather than expecting
        the job to retry on its own."""
        config.MAX_ATTEMPTS = 2
        job_id = self.create_job("user-a")
        for _ in range(config.MAX_ATTEMPTS + 2):
            if self.state_of(job_id) == model.FAILED:
                break
            self.settle(lambda: self.state_of(job_id) == model.ASSIGNED, ticks=50)
            if self.state_of(job_id) != model.ASSIGNED:
                break
            self.supply_key(job_id)
            self.settle(lambda: self.state_of(job_id) in (model.ASSIGNED, model.QUEUED,
                                                          model.FAILED), ticks=50)

        self.assertEqual(self.state_of(job_id), model.FAILED,
                         f"events: {[e['detail'] for e in store.list_events(job_id)]}")
        self.assertGreaterEqual(store.get_job(job_id)["attempts"], 2)
        self.assertIn("gave up", store.get_job(job_id)["error"])

    def test_requeue_drops_the_stale_wrapped_key(self):
        """After a requeue the browser must wrap again — the old key was for the
        TEE we just released."""
        config.MAX_ATTEMPTS = 5
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: store.get_job(job_id)["attempts"] >= 1)
        self.assertIsNone(store.get_wrapped_key(job_id, "tee-1"))


class TestLiveness(SchedulerTestCase):
    """A running job is judged on liveness, not elapsed time.

    Anonymisation legitimately runs for hours, so the reaper must only fire when
    an enclave has actually gone silent — never merely because a job is long.
    """

    n_tees = 1
    fail_modes = {"tee-1": "silent"}

    def test_dead_enclave_is_reaped(self):
        config.JOB_POLL_SECONDS = 0
        config.JOB_STALL_SECONDS = 0
        config.MAX_ATTEMPTS = 1
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)

        self.mocks[0].stop()  # enclave goes away entirely
        self.assertTrue(
            self.settle(lambda: self.state_of(job_id) == model.FAILED),
            f"expected FAILED, got {self.state_of(job_id)}",
        )
        self.assertIn("no sign of life", store.get_job(job_id)["error"])

    def test_long_running_job_is_not_killed_while_it_reports_progress(self):
        """The regression that matters: a job running far longer than the stall
        window must survive, because the enclave keeps answering."""
        config.JOB_POLL_SECONDS = 0
        config.JOB_STALL_SECONDS = 1
        config.MAX_ATTEMPTS = 1

        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)
        # Only now pin the enclave busy: setting it earlier would mark the TEE
        # unassignable and the job would never leave the queue.
        self.mocks[0].force_busy = True

        # Well past JOB_STALL_SECONDS, with the enclave reporting mid-pipeline
        # throughout. Backdating updated_at proves the liveness poll is what
        # keeps the job alive, not a fresh timestamp from some other write.
        store.set_fields(job_id, updated_at=store.now() - 10_000)
        self.pump(3)
        self.assertEqual(self.state_of(job_id), model.RUNNING,
                         "a live enclave's long job must not be reaped")

    def test_absolute_ceiling_is_off_by_default(self):
        self.assertEqual(config.JOB_MAX_RUNTIME_SECONDS, 0,
                         "an absolute runtime cap would kill legitimate multi-hour runs")


class TestDurability(SchedulerTestCase):
    n_tees = 2

    def test_queue_survives_a_restart(self):
        """State lives in SQLite, not the heap. A restart mid-queue must not
        lose jobs — the failure mode of the service this replaces."""
        job_ids = [self.create_job(f"user-{i}") for i in range(4)]
        self.pump(3)
        before = {j: self.state_of(j) for j in job_ids}

        # Simulate a process restart: new scheduler, new connection, same disk.
        self.scheduler.stop()
        store._local.__dict__.clear()
        self.scheduler = Scheduler(COMPOSE_URLS)
        for mock in self.mocks:
            store.upsert_tee(mock.tee_id, mock.base_url)

        after = {j: self.state_of(j) for j in job_ids}
        self.assertEqual(before, after)
        self.assertEqual(sum(1 for s in after.values() if s == model.ASSIGNED), 2)
        self.assertEqual(sum(1 for s in after.values() if s == model.QUEUED), 2)

    def test_events_record_every_transition(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)
        states = [e["state"] for e in store.list_events(job_id)]
        for expected in (model.QUEUED, model.ASSIGNED, model.KEYED,
                         model.DISPATCHING, model.RUNNING):
            self.assertIn(expected, states)


class TestCallback(SchedulerTestCase):
    n_tees = 1

    def test_callback_requires_the_shared_secret(self):
        job_id = self.create_job("user-a")
        resp = self.client.post(f"/internal/jobs/{job_id}/callback", json={})
        self.assertEqual(resp.status_code, 401)
        resp = self.client.post(f"/internal/jobs/{job_id}/callback", json={},
                                headers={"X-Callback-Secret": "wrong"})
        self.assertEqual(resp.status_code, 401)

    def test_callback_completes_the_job_and_frees_the_tee(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)

        resp = self.client.post(
            f"/internal/jobs/{job_id}/callback",
            json={"output_url": "https://example.invalid/out.enc"},
            headers={"X-Callback-Secret": "test-secret"},
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.state_of(job_id), model.COMPLETED)
        self.assertEqual(store.get_job(job_id)["output_url"],
                         "https://example.invalid/out.enc")

        # The TEE is only reassignable once the enclave itself reports idle —
        # a completed job record is not on its own proof the box is free.
        next_job = self.create_job("user-b")
        self.assertTrue(
            self.settle(lambda: self.state_of(next_job) == model.ASSIGNED),
            f"TEE never became reassignable; health={store.get_tee('tee-1')['health']}",
        )

    def test_tee_is_not_reassigned_while_the_enclave_is_still_working(self):
        """A completion signal that arrives while the enclave is genuinely still
        executing must not free the TEE — deploying onto a busy enclave makes it
        restart, destroying the in-flight run."""
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)

        self.mocks[0].force_busy = True   # enclave insists it is still working
        self.scheduler.complete(job_id, "https://example.invalid/out.enc", None)

        next_job = self.create_job("user-b")
        self.pump(5)
        self.assertEqual(self.state_of(next_job), model.QUEUED)
        self.assertEqual(store.get_tee("tee-1")["health"], "busy")


class TestBundleShape(SchedulerTestCase):
    """The bundle handed to the enclave must satisfy its decrypt contract.

    These are silent-fallback traps: the enclave does not reject a partial
    bundle, it quietly does something less safe.
    """

    n_tees = 1

    def test_per_run_output_key_is_sent_complete_or_not_at_all(self):
        """The enclave enables per-run output encryption only when
        outputWrappedKey, outputBaseIv and runId are ALL present. Send two of
        three and it silently encrypts the user's results under the shared Key
        Vault key that every tenant can read."""
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        job = store.get_job(job_id)
        keys = store.get_wrapped_key(job_id, job["tee_id"])

        bundle = self.scheduler._build_bundle(job, keys)["payload"]
        trio = {"outputWrappedKey", "outputBaseIv", "runId"}
        present = trio & bundle.keys()
        self.assertIn(len(present), (0, 3),
                      f"partial per-run output key set: {sorted(present)}")
        self.assertEqual(bundle["runId"], job_id)

    def test_output_key_withheld_when_base_iv_missing(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        store.set_fields(job_id, output_base_iv=None)
        job = store.get_job(job_id)
        keys = store.get_wrapped_key(job_id, job["tee_id"])

        bundle = self.scheduler._build_bundle(job, keys)["payload"]
        self.assertNotIn("outputWrappedKey", bundle,
                         "an unusable output key must be withheld, not half-sent")

    def test_bundle_carries_config_and_wrapped_key(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        job = store.get_job(job_id)
        keys = store.get_wrapped_key(job_id, job["tee_id"])

        bundle = self.scheduler._build_bundle(job, keys)
        self.assertEqual(bundle["version"], "1.0")
        self.assertIn("config", bundle["payload"]["encryptedFiles"])
        self.assertTrue(bundle["payload"]["wrappedKey"])
        # decrypt_bundle names the config file from here; without it the enclave
        # falls back to a generic name the pipeline config may not expect.
        self.assertIn("config", bundle["metadata"]["fileNames"])


class TestPowerReconciliation(SchedulerTestCase):
    """A powered-off TEE must come back to the fleet.

    Once deallocated it never answers again, so nothing but the control plane
    can correct its recorded state. Miss that and the fleet loses a machine per
    power cycle, silently.
    """

    n_tees = 1

    def setUp(self):
        super().setUp()
        self._real_power_state = azure_compute.power_state
        azure_compute.power_state = lambda vm_id: self.reported_power
        self.reported_power = "deallocated"
        store.update_tee("tee-1", azure_vm_id="/fake/vm/kanon-tee-1")

    def tearDown(self):
        azure_compute.power_state = self._real_power_state
        super().tearDown()

    def test_deallocating_tee_becomes_deallocated_and_startable(self):
        store.update_tee("tee-1", power_state="deallocating")
        self.mocks[0].stop()  # a deallocated TEE stops answering

        self.pump(2)
        self.assertEqual(store.get_tee("tee-1")["power_state"], "deallocated")
        self.assertEqual([t["tee_id"] for t in store.startable_tees()], ["tee-1"],
                         "a deallocated TEE must be eligible to start again")

    def test_queued_job_starts_a_deallocated_tee(self):
        store.update_tee("tee-1", power_state="deallocated")
        self.mocks[0].stop()
        started = []
        real_start = azure_compute.start
        azure_compute.start = lambda vm_id: started.append(vm_id)
        try:
            self.create_job("user-a")
            self.pump(2)
        finally:
            azure_compute.start = real_start
        self.assertEqual(len(started), 1, "queue pressure should power on a TEE")


class TestRouteRegistration(unittest.TestCase):
    """The job routes must coexist with the legacy ones on a single app.

    Flask keys endpoints by view-function name, so two blueprint-less modules
    that both define `upload_init` collide at import — the app refuses to boot.
    Registering the job routes on a bare app (as every other test here does)
    cannot catch that, which is exactly how it reached a deployed service.
    """

    def test_job_routes_coexist_with_legacy_upload_routes(self):
        from routes.upload import register_upload_routes

        app = Flask(__name__)
        register_upload_routes(app, "http://enclave.invalid:4000")
        register_job_routes(app, Scheduler(COMPOSE_URLS))  # must not raise

        rules = {r.rule for r in app.url_map.iter_rules()}
        self.assertIn("/jobs", rules)
        self.assertIn("/jobs/<job_id>/upload/init", rules)
        self.assertIn("/enclave/upload/init", rules)

    def test_registering_twice_is_a_clean_error(self):
        """Guards the inverse mistake: the same routes registered twice should
        fail loudly at boot rather than silently shadowing one another."""
        app = Flask(__name__)
        register_job_routes(app, Scheduler(COMPOSE_URLS))
        with self.assertRaises(AssertionError):
            register_job_routes(app, Scheduler(COMPOSE_URLS))


class TestModelInvariants(unittest.TestCase):
    def test_terminal_states_have_no_exits(self):
        for state in model.TERMINAL:
            for target in (model.QUEUED, model.RUNNING, model.COMPLETED):
                self.assertFalse(model.can_transition(state, target))

    def test_illegal_transition_raises(self):
        with self.assertRaises(model.IllegalTransition):
            model.assert_transition(model.COMPLETED, model.RUNNING)

    def test_holds_tee_and_holds_spool_stay_consistent(self):
        """Any state holding a TEE is mid-flight, so it must also hold its
        spool — dispatch reads chunks from disk."""
        self.assertTrue(model.HOLDS_TEE.issubset(model.HOLDS_SPOOL))
        self.assertFalse(model.HOLDS_TEE & model.TERMINAL)


if __name__ == "__main__":
    unittest.main(verbosity=2)
