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
from unittest.mock import patch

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
from jobs.teeclient import BUNDLE_WAIT_STEP, TeeClient, TeeError, public_key_fingerprint  # noqa: E402
from routes.jobs import register_job_routes  # noqa: E402
from tests.mock_enclave import MockEnclave  # noqa: E402
from tests.test_ratls import EnclaveStub, make_cert  # noqa: E402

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
        config.MAX_ATTEMPTS = 3
        config.TICK_SECONDS = 0.05
        config.IDENTITY_POLL_SECONDS = 0
        config.IDLE_DEALLOCATE_SECONDS = 10_000  # never deallocate mid-test
        config.WARM_SPARE = 1
        config.BOOT_DEADLINE_SECONDS = 300
        config.START_RETRY_SECONDS = 60
        config.POWER_RECONCILE_SECONDS = 10_000  # never reconcile mid-test
        config.JOB_POLL_SECONDS = 300
        config.JOB_STALL_SECONDS = 3600
        config.JOB_MAX_RUNTIME_SECONDS = 0
        config.UPLOAD_TTL_SECONDS = 1800

        # Dispatch now attests the enclave over RA-TLS and re-keys the job for
        # the key inside the verified token. Both halves are exercised for real
        # elsewhere — jobs/ratls.py against a live TLS server in test_ratls, and
        # against kanon-tee-1 over the wire — so here the whole step is replaced
        # with a stub. These tests are about queueing, state transitions and
        # failure handling; standing up a vTPM to test FIFO ordering would test
        # nothing extra and would not run on a laptop.
        self._attested = []

        def fake_attest_and_rekey(tee, stored):
            self._attested.append(tee["tee_id"])
            return {
                "wrapped_key": b"\xab" * 256,
                "output_wrapped_key": (b"\xcd" * 256) if stored["output_wrapped_key"] else None,
                "key_fingerprint": "stub-fingerprint",
            }

        patcher = patch.object(Scheduler, "_attest_and_rekey",
                                    side_effect=fake_attest_and_rekey, autospec=False)
        patcher.start()
        self.addCleanup(patcher.stop)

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
                   fmt: str = "csv", keyed: bool = True) -> str:
        body = {
            "application": "skald",
            "ingest_mode": ingest_mode,
            "config_ciphertext": "gAAAAA-fake-fernet-token",
            "urls_ciphertext": '{"blobUrl": "gAAAAA-fake"}',
            "base_iv": base64.b64encode(b"\x00" * 12).decode(),
            "output_base_iv": base64.b64encode(b"\x01" * 12).decode(),
        }
        if keyed:
            # The browser wraps for the middleware and is then done — this is
            # the whole flow now, so it belongs in the default fixture.
            body["wrapped_key"] = base64.b64encode(b"\xab" * 256).decode()
            body["output_wrapped_key"] = base64.b64encode(b"\xcd" * 256).decode()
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

    def supply_key(self, job_id: str, sub: str = "user-a", expect: int = 200,
                   wrapped: bytes | None = None) -> None:
        """Post a wrapped key for a job created without one."""
        resp = self.client.post(
            f"/jobs/{job_id}/key",
            json={
                "wrapped_key": base64.b64encode(wrapped or b"\xab" * 256).decode(),
                "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
            },
            headers=auth_headers(sub),
        )
        self.assertEqual(resp.status_code, expect, resp.get_data(as_text=True))

    def state_of(self, job_id: str) -> str:
        return store.get_job(job_id)["state"]

    def run_to_completion(self, job_id: str) -> None:
        """Drive one job all the way through, signalling completion by hand.

        The mock enclave only calls back when it has a callback URL, and most
        cases here run without one so the test controls timing. Waiting for the
        mock to actually finish before signalling matters: completing early
        would free the TEE while the enclave is still executing, which is the
        situation the scheduler's busy check exists to refuse.
        """
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        f"job never reached RUNNING: {self.state_of(job_id)}")
        self.assertTrue(self.settle(lambda: job_id in self.mocks_completed()),
                        "mock enclave never finished the job")
        self.scheduler.complete(job_id, "https://example.invalid/out.enc", None)
        self.pump(2)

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
        # Checked by "holds a TEE" rather than an exact state: a keyed job now
        # runs straight through KEYED -> DISPATCHING -> RUNNING without pausing
        # for the browser, so which of those it is caught in is a race.
        assigned = [j for j in job_ids if self.state_of(j) in model.HOLDS_TEE]
        self.assertEqual(len(assigned), 2, "exactly one job per TEE should be assigned")
        self.assertEqual(
            sum(1 for j in job_ids if self.state_of(j) == model.QUEUED), 3
        )

        # FIFO: the two oldest jobs are the ones that got TEEs.
        self.assertEqual(assigned, job_ids[:2])

        completed = []
        for _ in range(10):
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


class TestDirectUploadAcceptsEveryFormat(SchedulerTestCase):
    """Direct upload accepted CSV only; it now accepts everything blob does.

    The `format` allow-list and the per-format cap are the same dict
    (MAX_TOTAL_BYTES), so widening the allow-list and setting the caps is one
    change — these lock the contract the UI now depends on.
    """

    n_tees = 1

    def _create(self, application, fmt):
        body = {
            "application": application,
            "ingest_mode": model.INGEST_UPLOAD,
            "format": fmt,
            "config_ciphertext": "gAAAAA-fake",
            "base_iv": base64.b64encode(b"\x00" * 12).decode(),
            "output_base_iv": base64.b64encode(b"\x01" * 12).decode(),
            "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
            "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
        }
        return self.client.post("/jobs", json=body, headers=auth_headers("user-a"))

    def test_all_five_formats_are_accepted(self):
        for fmt in ("csv", "json", "excel", "dicom", "image"):
            with self.subTest(fmt=fmt):
                resp = self._create("skald", fmt)
                self.assertEqual(resp.status_code, 201,
                                 f"{fmt} rejected: {resp.get_data(as_text=True)}")

    def test_an_unknown_format_is_still_rejected_at_creation(self):
        resp = self._create("skald", "parquet")
        self.assertEqual(resp.status_code, 400,
                         "an unrecognised format must fail at job creation, "
                         "not later inside an enclave")

    def test_every_application_may_upload(self):
        # dicom/image arrive as their own applications; dp and skald_image must
        # be creatable over upload, not just skald.
        for app, fmt in (("dp", "csv"), ("skald", "csv"),
                         ("skald_dicom", "dicom"), ("skald_image", "image")):
            with self.subTest(app=app):
                resp = self._create(app, fmt)
                self.assertEqual(resp.status_code, 201,
                                 f"{app} could not upload: {resp.get_data(as_text=True)}")

    def test_caps_are_300mb_for_bulk_formats_and_25mb_for_preview_bound(self):
        from routes.jobs import MAX_TOTAL_BYTES
        mb = 1024 * 1024
        self.assertEqual(MAX_TOTAL_BYTES["csv"], 300 * mb)
        self.assertEqual(MAX_TOTAL_BYTES["json"], 300 * mb)
        self.assertEqual(MAX_TOTAL_BYTES["dicom"], 300 * mb)
        self.assertEqual(MAX_TOTAL_BYTES["excel"], 25 * mb)
        self.assertEqual(MAX_TOTAL_BYTES["image"], 25 * mb)

    def test_upload_init_enforces_the_per_format_cap(self):
        from routes.jobs import MAX_TOTAL_BYTES
        # image is capped at 25 MB: 30 MB must be refused, 10 MB accepted.
        job_id = self._create("skald_image", "image").get_json()["job_id"]
        over = self.client.post(
            f"/jobs/{job_id}/upload/init",
            json={"total_bytes": 30 * 1024 * 1024, "chunk_size": 64 * 1024,
                  "total_chunks": 480, "filename": "x.png"},
            headers=auth_headers("user-a"))
        self.assertEqual(over.status_code, 413,
                         "a 30MB image must exceed the 25MB image cap")
        self.assertLess(25 * 1024 * 1024, MAX_TOTAL_BYTES["csv"],
                        "and a 30MB CSV would be fine — the cap is per-format")


class TestFolderUpload(SchedulerTestCase):
    """A folder arrives as one `<folder>.tar` under the member `format`.

    Only /upload/init and job creation know about it: the cap is per-format
    folder cap instead of per-file cap, folder-ness is fixed at creation, and DP
    may not take one. Chunks, complete and dispatch are unchanged.
    """

    n_tees = 1
    MB = 1024 * 1024

    def _create(self, application, fmt, filename=None):
        body = {
            "application": application,
            "ingest_mode": model.INGEST_UPLOAD,
            "format": fmt,
            "config_ciphertext": "gAAAAA-fake",
            "base_iv": base64.b64encode(b"\x00" * 12).decode(),
            "output_base_iv": base64.b64encode(b"\x01" * 12).decode(),
            "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
            "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
        }
        if filename is not None:
            body["filename"] = filename
        return self.client.post("/jobs", json=body, headers=auth_headers("user-a"))

    def _init(self, job_id, total_bytes, filename):
        chunk = 64 * self.MB
        return self.client.post(
            f"/jobs/{job_id}/upload/init",
            json={"total_bytes": total_bytes, "chunk_size": chunk,
                  "total_chunks": -(-total_bytes // chunk), "filename": filename},
            headers=auth_headers("user-a"))

    def _job(self, application, fmt, filename):
        resp = self._create(application, fmt, filename)
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        return resp.get_json()["job_id"]

    def test_folder_caps(self):
        from routes.jobs import MAX_FOLDER_BYTES
        self.assertEqual(MAX_FOLDER_BYTES["dicom"], 1024 * self.MB)
        self.assertEqual(MAX_FOLDER_BYTES["image"], 1024 * self.MB)
        for fmt in ("csv", "json", "excel"):
            self.assertEqual(MAX_FOLDER_BYTES[fmt], 500 * self.MB, fmt)

    def test_a_1gib_dicom_folder_fits_the_chunk_ceiling(self):
        from routes.jobs import MAX_CHUNKS, MAX_CHUNK_BYTES, MAX_FOLDER_BYTES
        self.assertLessEqual(MAX_FOLDER_BYTES["dicom"], MAX_CHUNKS * (MAX_CHUNK_BYTES - 64),
                             "the folder cap must be reachable at the UI's 64 MiB chunks")

    def test_an_image_folder_is_allowed_past_the_per_image_cap(self):
        job_id = self._job("skald_image", "image", "xrays.tar")
        self.assertEqual(self._init(job_id, 80 * self.MB, "xrays.tar").status_code, 200)

    def test_the_same_size_as_one_image_is_still_refused(self):
        job_id = self._job("skald_image", "image", "x.png")
        self.assertEqual(self._init(job_id, 80 * self.MB, "x.png").status_code, 413)

    def test_folder_caps_bind_at_their_edge(self):
        for app, fmt, cap in (("skald_dicom", "dicom", 1024), ("skald_image", "image", 1024),
                              ("skald", "csv", 500), ("skald", "json", 500),
                              ("skald", "excel", 500)):
            with self.subTest(fmt=fmt):
                at = self._job(app, fmt, "f.tar")
                self.assertEqual(self._init(at, cap * self.MB, "f.tar").status_code, 200)
                over = self._job(app, fmt, "f.tar")
                resp = self._init(over, cap * self.MB + 1, "f.tar")
                self.assertEqual(resp.status_code, 413)
                self.assertIn("folder", resp.get_json()["description"])

    def test_init_cannot_turn_a_file_job_into_a_folder(self):
        for created in ("x.png", None):
            with self.subTest(created=created):
                job_id = self._job("skald_image", "image", created)
                self.assertEqual(self._init(job_id, 80 * self.MB, "x.tar").status_code, 400)

    def test_init_cannot_turn_a_folder_job_into_a_file(self):
        job_id = self._job("skald_dicom", "dicom", "scans.tar")
        self.assertEqual(self._init(job_id, 10 * self.MB, "scans.dcm").status_code, 400)

    def test_init_may_still_name_a_file_job(self):
        # Older clients create without a filename and name the file at init.
        job_id = self._job("skald", "csv", None)
        self.assertEqual(self._init(job_id, 10 * self.MB, "data.csv").status_code, 200)

    def test_folder_filename_is_case_insensitive(self):
        job_id = self._job("skald_image", "image", "XRAYS.TAR")
        self.assertEqual(self._init(job_id, 80 * self.MB, "XRAYS.TAR").status_code, 200)

    def test_dp_may_not_take_a_folder(self):
        resp = self._create("dp", "csv", "patients.tar")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("differential privacy", resp.get_json()["description"])
        self.assertEqual(self._create("dp", "csv", "patients.csv").status_code, 201)

    def test_tar_is_not_a_format(self):
        self.assertEqual(self._create("skald", "tar", "f.tar").status_code, 400)

    def _create_blob(self, application, filename):
        body = {
            "application": application,
            "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake",
            "urls_ciphertext": '{"blobUrl": "gAAAAA-fake"}',
            "base_iv": base64.b64encode(b"\x00" * 12).decode(),
            "output_base_iv": base64.b64encode(b"\x01" * 12).decode(),
            "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
            "output_wrapped_key": base64.b64encode(b"\xcd" * 256).decode(),
            "filename": filename,
        }
        return self.client.post("/jobs", json=body, headers=auth_headers("user-a"))

    def test_a_cloud_folder_job_is_created_for_every_anonymisation_app(self):
        for app in ("skald", "skald_dicom", "skald_image"):
            with self.subTest(app=app):
                self.assertEqual(self._create_blob(app, "scans/").status_code, 201)

    def test_dp_may_not_take_a_cloud_folder(self):
        resp = self._create_blob("dp", "patients/")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("differential privacy", resp.get_json()["description"])
        self.assertEqual(self._create_blob("dp", "patients.csv").status_code, 201)

    def test_an_upload_job_cannot_carry_a_cloud_folder_name(self):
        self.assertEqual(self._create("skald_dicom", "dicom", "scans/").status_code, 400)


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


class TestWrapForMiddleware(SchedulerTestCase):
    """The browser wraps once, for the middleware, and is then done.

    This replaces TestWrapAtSubmit, which tested wrapping once per enclave
    against GET /fleet/keys — including fingerprint matching and skipping TEEs
    that had rotated. None of that exists any more: there is one key, it is not
    tied to any machine, and no enclave can invalidate it by rotating.
    """

    n_tees = 3

    def test_a_keyed_job_runs_with_no_further_client_contact(self):
        """The property the whole redesign exists for: the tab can close."""
        job_id = self.create_job()
        self.run_to_completion(job_id)
        self.assertEqual(self.state_of(job_id), model.COMPLETED)
        self.assertIn(job_id, self.mocks_completed())

    def test_job_reports_itself_keyed_at_creation(self):
        job_id = self.create_job()
        self.assertIsNotNone(store.get_wrapped_key(job_id))

    def test_an_unkeyed_job_is_never_claimed(self):
        """Without a key the job cannot run anywhere, so it must not tie up a
        machine — it waits in the queue costing nothing."""
        job_id = self.create_job(keyed=False)
        self.pump(5)
        self.assertEqual(self.state_of(job_id), model.QUEUED)
        self.assertIsNone(store.get_job(job_id)["tee_id"])

    def test_a_late_key_makes_an_unkeyed_job_runnable(self):
        job_id = self.create_job(keyed=False)
        self.pump(3)
        self.assertEqual(self.state_of(job_id), model.QUEUED)
        self.supply_key(job_id)
        self.run_to_completion(job_id)
        self.assertEqual(self.state_of(job_id), model.COMPLETED)

    def test_any_tee_can_run_any_job(self):
        """There is no affinity left between a job and a machine. Three jobs on
        three TEEs should spread rather than queueing behind one."""
        job_ids = [self.create_job(sub=f"user-{i}") for i in range(3)]
        self.assertTrue(self.settle(
            lambda: all(self.state_of(j) == model.RUNNING for j in job_ids)),
            f"not all running: {[self.state_of(j) for j in job_ids]}")
        self.assertEqual(len(set(self._attested)), 3,
                         f"work did not spread across the fleet: {self._attested}")
        for job_id in job_ids:
            self.run_to_completion(job_id)

    def test_wrong_sized_key_is_rejected_at_submit(self):
        resp = self.client.post("/jobs", json={
            "application": "skald",
            "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake",
            "wrapped_key": base64.b64encode(b"\x00" * 16).decode(),
        }, headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 400)
        self.assertIn("RSA-OAEP", resp.get_json()["description"])

    def test_fleet_keys_endpoint_is_gone(self):
        """It handed out per-enclave keys and was the reason the tab had to stay
        open. A 404 is the intended signal to move to GET /attestation."""
        resp = self.client.get("/fleet/keys", headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 404)


class TestAttestAndRekeyIsReachable(SchedulerTestCase):
    """Exercise the real _attest_and_rekey, not the stub.

    Every other case here replaces that method, which is reasonable — it needs a
    vTPM and a live enclave. But it meant nothing ever executed its body, and a
    plain `self._reference` typo shipped: on hardware the scheduler assigned the
    job, failed closed three times with `'Scheduler' object has no attribute
    '_reference'`, and gave up. Fail-closed worked; the fleet could not run.

    Pointing the method at a *dead port* does not catch that — the connection
    error fires long before the attribute is touched, which is exactly what the
    first version of this test did, and it passed happily with the bug
    reintroduced. So it needs a TLS server that actually completes a handshake
    and answers /enclave/attest, driving execution all the way into the verifier
    callback where the attribute is read.
    """

    def setUp(self):
        super().setUp()
        patch.stopall()          # undo the class-wide _attest_and_rekey stub
        self.stub = EnclaveStub(self.tls_cert, self.tls_key)
        self.stub.__enter__()
        self.addCleanup(self.stub.__exit__, None, None, None)

    @classmethod
    def setUpClass(cls):
        cls.tls_dir = tempfile.mkdtemp(prefix="sched-tls-")
        cls.tls_cert, cls.tls_key, cls.tls_spki = make_cert(cls.tls_dir, "enclave")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tls_dir, ignore_errors=True)

    def _run(self):
        scheduler = Scheduler(COMPOSE_URLS)
        config.RATLS_PORT = self.stub.port
        tee = {"tee_id": "tee-1", "base_url": "http://127.0.0.1:9"}
        stored = {"wrapped_key": b"\xab" * 256, "output_wrapped_key": None}
        with self.assertRaises(Exception) as ctx:
            scheduler._attest_and_rekey(tee, stored)
        return str(ctx.exception)

    def test_body_executes_without_a_typo(self):
        """The stub's token will not verify — that is fine and expected. What
        matters is *how* it fails: on attestation, not on the method tripping
        over its own attributes."""
        message = self._run()
        for broken in ("has no attribute", "AttributeError", "NameError",
                       "is not defined"):
            self.assertNotIn(broken, message,
                             f"_attest_and_rekey has a bug in its own body: {message}")

    def test_it_fails_closed_on_an_unverifiable_token(self):
        """No key may be produced for an enclave whose attestation does not
        verify — the stub's placeholder token never will."""
        self.assertIn("attestation", self._run().lower())


class TestAttestationHappensAfterDeploy(SchedulerTestCase):
    """Ordering, and it is load-bearing.

    `deploy` mints the enclave's keypair for the run — that is what ephemeral
    per-run keys mean. So attesting *before* it wraps the data key for a key
    deploy then discards, and the enclave rejects a bundle it cannot decrypt.
    That shipped, and cost a real job three requeues and a bare 400 from
    /enclave/bundle/upload that named the symptom rather than the cause.

    Nothing else in this file catches it: the mock enclave accepts any bundle,
    so only the call order can be asserted.
    """

    def test_deploy_runs_before_the_key_is_wrapped(self):
        order: list[str] = []
        real_deploy = TeeClient.deploy

        def spy_deploy(client_self, *a, **kw):
            order.append("deploy")
            return real_deploy(client_self, *a, **kw)

        def spy_rekey(scheduler_self, tee, stored):
            order.append("attest_and_rekey")
            return {"wrapped_key": b"\xab" * 256,
                    "output_wrapped_key": b"\xcd" * 256,
                    "key_fingerprint": "stub"}

        patch.stopall()
        with patch.object(TeeClient, "deploy", spy_deploy), \
             patch.object(Scheduler, "_attest_and_rekey", spy_rekey):
            job_id = self.create_job()
            self.settle(lambda: self.state_of(job_id) in
                        (model.RUNNING, model.FAILED, model.COMPLETED))

        self.assertIn("deploy", order, "the job never reached deploy")
        self.assertIn("attest_and_rekey", order, "the job never attested")
        self.assertLess(
            order.index("deploy"), order.index("attest_and_rekey"),
            "attested before deploy — the key would be wrapped for a keypair "
            f"deploy then replaces (call order: {order})",
        )


class TestWaitsForTheDeployToBeReady(unittest.TestCase):
    """POST /enclave/deploy is asynchronous, and that is the whole hazard.

    It Popens deploy_enclave.py and answers within milliseconds, while the
    enclave goes on to mint its per-run keypair at step 2 and block for the
    bundle at step 7. Attesting against the state a few milliseconds later
    captures the *previous* run's key — which is what a real job hit, three
    times, as a bare 400 from /enclave/bundle/upload.

    Moving the attestation after the deploy call was necessary and not
    sufficient: "after the call returns" and "after the work finishes" are not
    the same thing when the call is asynchronous.
    """

    def client(self):
        return TeeClient("tee-x", "http://127.0.0.1:9")

    def test_returns_once_the_enclave_asks_for_the_bundle(self):
        with patch.object(TeeClient, "state",
                          return_value={"step": 7, "maxSteps": 11, "job_id": "j1"}):
            self.client().wait_until_ready_for_bundle("j1")

    def test_keeps_waiting_while_the_deploy_is_still_early(self):
        """Step 2 is where the keypair is minted. Wrapping a key at that moment
        races the very thing being waited for."""
        with patch.object(TeeClient, "state",
                          return_value={"step": 2, "maxSteps": 11, "job_id": "j1"}):
            with self.assertRaises(TeeError) as ctx:
                self.client().wait_until_ready_for_bundle("j1", timeout=1)
        self.assertIn("did not reach the bundle wait", str(ctx.exception))

    def test_a_step_count_for_another_job_is_not_ours(self):
        """A singleton status endpoint will happily report someone else's
        progress. Treating it as ours would send this job's key into a machine
        busy with a different one."""
        with patch.object(TeeClient, "state",
                          return_value={"step": 9, "job_id": "someone-else"}):
            with self.assertRaises(TeeError) as ctx:
                self.client().wait_until_ready_for_bundle("j1", timeout=1)
        self.assertIn("not j1", str(ctx.exception))

    def test_an_unreachable_enclave_keeps_polling_then_times_out(self):
        """The manager refuses connections briefly while it restarts; that is
        not a reason to abandon the deploy, only to keep waiting."""
        with patch.object(TeeClient, "state", side_effect=TeeError("connection refused")):
            with self.assertRaises(TeeError) as ctx:
                self.client().wait_until_ready_for_bundle("j1", timeout=1)
        self.assertIn("did not reach the bundle wait", str(ctx.exception))


class TestCiphertextSerialisation(SchedulerTestCase):
    """The ciphertext the browser hands us must reach the enclave as JSON.

    It used to be stored with `str()`, which is correct for a pre-serialised
    string and silently wrong for an object: `str({"blobUrl": "..."})` is a
    Python repr with single quotes. Nothing in the middleware noticed, because
    the value is deliberately opaque here — it surfaced three hops away as the
    enclave rejecting its own bundle with "'str' object has no attribute 'get'",
    a message pointing nowhere near the cause. Four real jobs died on it.
    """

    def _urls_of(self, job_id: str):
        import json as _json
        raw = store.get_job(job_id)["urls_ciphertext"]
        return _json.loads(raw.decode())

    def _create(self, urls):
        body = {
            "application": "skald",
            "ingest_mode": model.INGEST_BLOB,
            "config_ciphertext": "gAAAAA-fake",
            "urls_ciphertext": urls,
            "wrapped_key": base64.b64encode(b"\xab" * 256).decode(),
        }
        resp = self.client.post("/jobs", json=body, headers=auth_headers("user-a"))
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        return resp.get_json()["job_id"]

    def test_an_object_is_stored_as_json_not_a_python_repr(self):
        job_id = self._create({"blobUrl": "gAAAA-blob", "keyVaultUrl": "gAAAA-kv"})
        self.assertEqual(self._urls_of(job_id),
                         {"blobUrl": "gAAAA-blob", "keyVaultUrl": "gAAAA-kv"})

    def test_a_json_string_still_round_trips(self):
        """Older clients send it pre-serialised; both shapes must work."""
        job_id = self._create('{"blobUrl": "gAAAA-blob"}')
        self.assertEqual(self._urls_of(job_id), {"blobUrl": "gAAAA-blob"})

    def test_the_bundle_carries_encrypted_urls_as_an_object(self):
        """The shape the enclave actually indexes into. A string here is what
        broke it: payload['encryptedUrls'].get('blobUrl') needs a mapping."""
        job_id = self._create({"blobUrl": "gAAAA-blob"})
        job = store.get_job(job_id)
        bundle = self.scheduler._build_bundle(
            job, {"wrapped_key": b"\xab" * 256, "output_wrapped_key": None}
        )
        urls = bundle["payload"]["encryptedUrls"]
        self.assertIsInstance(urls, dict,
                              "the enclave indexes into this; a string breaks it")
        self.assertEqual(urls.get("blobUrl"), "gAAAA-blob")


class TestHealthDoesNotDependOnACachedToken(SchedulerTestCase):
    """An enclave with a stale cached attestation is still dispatchable.

    Health used to require `jwt_exp > now`. That was right when the browser
    consumed enclave tokens through /fleet/keys, and wrong the moment the
    middleware started attesting each enclave fresh over RA-TLS at dispatch —
    nothing reads the cached token any more.

    Left in, it deadlocked the whole fleet: eight hours after the last deploy
    (or immediately after one, since deploy clears jwt-response.txt) every node
    reported "unattested", no job could be claimed, and the scheduler answered
    the growing queue by starting all five machines and assigning to none. A real
    job sat QUEUED while the entire fleet powered on around it.
    """

    n_tees = 1

    def test_a_job_is_dispatched_to_an_enclave_with_an_expired_token(self):
        for mock in self.mocks:
            mock.jwt_exp = store.now() - 3600      # expired an hour ago

        job_id = self.create_job()
        self.assertTrue(
            self.settle(lambda: self.state_of(job_id) in
                        (model.RUNNING, model.COMPLETED)),
            f"an expired cached token blocked dispatch: {self.state_of(job_id)}",
        )

    def test_health_is_ok_when_the_enclave_answers_with_a_key(self):
        for mock in self.mocks:
            mock.jwt_exp = store.now() - 3600
        self.pump(3)
        self.assertEqual(store.get_tee("tee-1")["health"], "ok")

    def test_an_enclave_with_no_keypair_is_still_unattested(self):
        """The check that remains: a node that cannot name a public key has
        nothing to dispatch to."""
        for mock in self.mocks:
            mock.public_key = None
        self.pump(3)
        self.assertEqual(store.get_tee("tee-1")["health"], "unattested")


class TestAFailedDispatchDoesNotPoisonAnEnclave(unittest.TestCase):
    """A dispatch that fails after deploy must not remove a machine from the fleet.

    The enclave clears its state only on a successful step 11, or when a new
    deploy restarts the service. So a dispatch that fails after deploy leaves it
    parked at the bundle wait indefinitely — the wait raises on timeout and
    nothing resets the step.

    Counting that as busy deadlocked the node: busy -> health never returns to
    "ok" -> claim_tee_for_job skips it -> it can never receive the deploy that
    would have cleared it. One failed dispatch cost a machine until someone
    power-cycled it, and a job retrying across the fleet poisoned every node it
    touched — which is exactly what four consecutive live jobs did.
    """

    def busy_at(self, step):
        with patch.object(TeeClient, "state", return_value={"step": step}):
            return Scheduler._enclave_busy(TeeClient("tee-x", "http://127.0.0.1:9"))

    def test_an_abandoned_bundle_wait_is_reclaimable(self):
        self.assertFalse(self.busy_at(BUNDLE_WAIT_STEP),
                         "a node parked at the bundle wait is stranded, not busy")

    def test_real_work_still_counts_as_busy(self):
        """Steps 8-10 are decrypting and computing. Redeploying there destroys
        work that is genuinely in flight."""
        for step in (8, 9, 10):
            self.assertTrue(self.busy_at(step), f"step {step} must count as busy")

    def test_deploy_in_progress_still_counts_as_busy(self):
        for step in (1, 2, 5):
            self.assertTrue(self.busy_at(step), f"step {step} must count as busy")

    def test_idle_and_complete_are_not_busy(self):
        self.assertFalse(self.busy_at(0))
        self.assertFalse(self.busy_at(11))

    def test_an_unreadable_state_fails_closed(self):
        """Failing open costs a job; failing closed costs a scheduling round."""
        with patch.object(TeeClient, "state", side_effect=TeeError("unreachable")):
            self.assertTrue(
                Scheduler._enclave_busy(TeeClient("tee-x", "http://127.0.0.1:9")))


class TestALostCallbackDoesNotHangForever(SchedulerTestCase):
    """A finished enclave must not read as "still working".

    Step 11 is "Secure Computation Complete". Counting it as alive turned a lost
    completion callback into a permanent hang: the enclave sat at 11 still
    reporting our job id, every liveness poll reset the stall clock, and the job
    stayed RUNNING with nothing left to advance it. That is not hypothetical —
    it happened to a real job while the fleet was still calling back to a
    middleware address that had been deleted.
    """

    n_tees = 1

    def test_a_finished_enclave_is_not_reported_alive(self):
        job = {"job_id": "job-1", "tee_id": "tee-1"}
        with patch.object(TeeClient, "state",
                          return_value={"step": 11, "job_id": "job-1"}):
            self.assertFalse(self.scheduler._job_alive(job),
                             "a completed enclave must not keep the stall clock alive")

    def test_a_working_enclave_is_still_alive(self):
        job = {"job_id": "job-1", "tee_id": "tee-1"}
        for step in (1, 7, 10):
            with patch.object(TeeClient, "state",
                              return_value={"step": step, "job_id": "job-1"}):
                self.assertTrue(self.scheduler._job_alive(job),
                                f"step {step} is real work in flight")

    def test_an_enclave_working_on_another_job_is_not_ours(self):
        job = {"job_id": "job-1", "tee_id": "tee-1"}
        with patch.object(TeeClient, "state",
                          return_value={"step": 9, "job_id": "someone-else"}):
            self.assertFalse(self.scheduler._job_alive(job))


class TestLivenessKeepsLongJobsAlive(SchedulerTestCase):
    """A job that is alive must not be reaped for being long.

    `set_fields(job_id)` with no kwargs returned early, so neither the liveness
    poll nor the chunk receiver ever moved `updated_at` — the stall clock never
    reset and EVERY running job died at JOB_STALL_SECONDS.

    The existing suite cannot see this: it sets JOB_POLL_SECONDS = 0, which makes
    the poll always due so the stall branch never runs. These tests use a
    production-shaped interval, where the poll is *not* due on most ticks.
    """

    n_tees = 1

    def test_touch_writes_updated_at(self):
        job_id = self.create_job()
        before = store.get_job(job_id)["updated_at"]
        time.sleep(1.1)
        store.set_fields(job_id)
        self.assertGreater(store.get_job(job_id)["updated_at"], before,
                           "set_fields() with no kwargs must still touch updated_at")

    def test_a_live_job_is_not_reaped_when_the_poll_is_not_due(self):
        config.JOB_POLL_SECONDS = 300      # production-shaped: poll rarely due
        config.JOB_STALL_SECONDS = 2

        job_id = self.create_job()
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING))

        # Mark it polled-just-now and alive, exactly as a real liveness check
        # would, then let the stall window elapse.
        self.scheduler._last_liveness[job_id] = time.monotonic()
        with patch.object(Scheduler, "_job_alive", return_value=True):
            for _ in range(12):
                self.scheduler.tick()
                time.sleep(0.25)

        self.assertEqual(self.state_of(job_id), model.RUNNING,
                         "a live job was reaped because the stall clock never reset")


class TestAnUnkeyedJobDoesNotWedgeTheQueue(SchedulerTestCase):
    """One unrunnable job must not stop the fleet.

    `_assign` treated "this job has no key" the same as "no TEE is free" and
    `break`ed out of the FIFO scan. Nothing sweeps QUEUED, so a single unkeyed
    job blocked every other user's work indefinitely.
    """

    n_tees = 1

    def test_a_keyed_job_still_runs_behind_an_unkeyed_one(self):
        blocker = self.create_job(sub="user-a", keyed=False)
        runnable = self.create_job(sub="user-b")

        self.assertTrue(
            self.settle(lambda: self.state_of(runnable) in
                        (model.RUNNING, model.COMPLETED)),
            f"an unkeyed job blocked the queue; runnable job is "
            f"{self.state_of(runnable)}",
        )
        self.assertEqual(self.state_of(blocker), model.QUEUED)

    def test_an_unkeyed_job_is_eventually_failed_not_left_pending(self):
        """Skipping it unblocks the queue, but it must not linger as a job the
        user sees as 'queued' forever."""
        config.UPLOAD_TTL_SECONDS = 0
        job_id = self.create_job(keyed=False)
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.FAILED))
        self.assertIn("no data key", store.get_job(job_id)["error"])


class TestResultOutlivesTheEnclave(SchedulerTestCase):
    """The run's status payload must survive the enclave being deallocated."""

    n_tees = 1

    def test_callback_result_is_stored_and_returned(self):
        job_id = self.create_job()
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)

        payload = {"status": "success", "application": "skald-dicom",
                   "outputs": {"dicom": {"outputBlobUrl": "https://example/out.enc"}}}
        self.scheduler.complete(job_id, "https://example/out.enc", None, payload)

        resp = self.client.get(f"/jobs/{job_id}", headers=auth_headers("user-a"))
        body = resp.get_json()
        self.assertEqual(body["state"], model.COMPLETED)
        self.assertEqual(
            body["result"]["outputs"]["dicom"]["outputBlobUrl"],
            "https://example/out.enc",
            "the enclave payload must come back on the job record",
        )

    def test_a_failed_run_still_keeps_its_status(self):
        """A failure's status explains why — worth more than the error string."""
        job_id = self.create_job()
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)
        self.scheduler.complete(job_id, None, "pipeline exploded",
                                {"status": "error", "message": "bad config"})
        self.assertEqual(store.get_result(job_id)["message"], "bad config")

    def test_a_result_is_never_served_to_another_user(self):
        job_id = self.create_job(sub="user-a")
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)
        self.scheduler.complete(job_id, "https://example/out.enc", None,
                                {"status": "success"})
        self.assertIsNone(store.latest_result_for_owner("user-b"))


class TestConfigFilenameIdentifiesTheApplication(SchedulerTestCase):
    """An image job must arrive at the enclave looking like an image job.

    skald-image's config carries no "format" key — the enclave identifies the
    job by the config file being named pipeline_config.json. The bundle
    hardcoded "generated-config.json" for every application, so that signal was
    destroyed in transit: the enclave treated an image run as CSV, appended
    ".csv" to a PNG, and skald-image exited 1 with "No files found in output
    directory" — a message pointing nowhere near the cause. A real job died on
    this.
    """

    def test_image_jobs_are_named_for_the_image_pipeline(self):
        job_id = self.create_job()
        job = dict(store.get_job(job_id))
        job["application"] = "skald_image"
        bundle = self.scheduler._build_bundle(
            job, {"wrapped_key": b"\xab" * 256, "output_wrapped_key": None}
        )
        self.assertEqual(bundle["metadata"]["fileNames"]["config"],
                         "pipeline_config.json")

    def test_other_applications_keep_the_default_name(self):
        job_id = self.create_job()
        job = dict(store.get_job(job_id))
        for application in ("skald", "dp", "skald_dicom"):
            job["application"] = application
            bundle = self.scheduler._build_bundle(
                job, {"wrapped_key": b"\xab" * 256, "output_wrapped_key": None}
            )
            self.assertEqual(bundle["metadata"]["fileNames"]["config"],
                             "generated-config.json",
                             f"{application} must keep the default config name")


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
    """POST /jobs/<id>/key, the late-keying path.

    Most of what this class used to cover is gone with the design: there is no
    ASSIGNED window to accept a key during, no tee_id to get wrong, and no
    fingerprint to go stale because an enclave rotated. What remains is
    validation and the fact that a key can arrive after the job.
    """

    def test_a_key_can_arrive_after_the_job(self):
        job_id = self.create_job(keyed=False)
        self.assertIsNone(store.get_wrapped_key(job_id))
        self.supply_key(job_id)
        self.assertIsNotNone(store.get_wrapped_key(job_id))

    def test_wrong_sized_wrapped_key_is_rejected(self):
        job_id = self.create_job(keyed=False)
        self.supply_key(job_id, wrapped=b"\x00" * 16, expect=400)

    def test_a_key_is_refused_once_the_job_is_terminal(self):
        """Accepting one would be misleading: nothing will ever run it."""
        job_id = self.create_job(keyed=False)
        self.client.delete(f"/jobs/{job_id}", headers=auth_headers("user-a"))
        self.supply_key(job_id, expect=409)

    def test_another_users_key_is_refused(self):
        job_id = self.create_job(sub="user-a", keyed=False)
        self.supply_key(job_id, sub="user-b", expect=404)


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
            self.settle(lambda: self.state_of(job_id) == model.KEYED, ticks=50)
            if self.state_of(job_id) != model.KEYED:
                break
            self.supply_key(job_id)
            self.settle(lambda: self.state_of(job_id) in (model.KEYED, model.QUEUED,
                                                          model.FAILED), ticks=50)

        self.assertEqual(self.state_of(job_id), model.FAILED,
                         f"events: {[e['detail'] for e in store.list_events(job_id)]}")
        self.assertGreaterEqual(store.get_job(job_id)["attempts"], 2)
        self.assertIn("gave up", store.get_job(job_id)["error"])

    def test_requeue_keeps_the_wrapped_key(self):
        """The inverse of the old behaviour, and the point of the redesign.

        The key is wrapped for the middleware, not for the TEE that just failed,
        so it stays valid for whichever machine picks the job up next. Previously
        a requeue had to discard a per-TEE key, and a job could run out of keys
        and strand with its browser long since closed.
        """
        config.MAX_ATTEMPTS = 5
        job_id = self.create_job("user-a")
        self.settle(lambda: store.get_job(job_id)["attempts"] >= 1)
        self.assertIsNotNone(store.get_wrapped_key(job_id),
                             "a requeue must not discard the middleware-wrapped key")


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

        # Quiesce BEFORE snapshotting, and without ticking. Dispatch runs on
        # worker threads and now polls the enclave for deploy readiness, so a
        # job can move between the two snapshots below and fail a comparison
        # that has nothing to do with durability. Ticking to settle does not
        # help — it is what advances them. Stop the scheduler and wait for the
        # threads it already started to finish instead.
        self.scheduler.stop()
        for _ in range(200):
            with self.scheduler._dispatch_lock:
                in_flight = [t for t in self.scheduler._dispatching.values() if t.is_alive()]
            if not in_flight:
                break
            time.sleep(0.05)

        before = {j: self.state_of(j) for j in job_ids}

        # Simulate a process restart: new scheduler, new connection, same disk.
        # Deliberately not started — nothing may move between the snapshots.
        store._local.__dict__.clear()
        self.scheduler = Scheduler(COMPOSE_URLS)
        for mock in self.mocks:
            store.upsert_tee(mock.tee_id, mock.base_url)

        after = {j: self.state_of(j) for j in job_ids}
        self.assertEqual(before, after, "a restart changed job state")
        # Two TEEs, so exactly two jobs hold one. Which of the TEE-holding
        # states they are in is timing-dependent now that a keyed job runs
        # straight through without pausing for the browser.
        self.assertEqual(
            sum(1 for s in after.values() if s in model.HOLDS_TEE), 2)
        self.assertEqual(sum(1 for s in after.values() if s == model.QUEUED), 2)

    def test_events_record_every_transition(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        self.settle(lambda: self.state_of(job_id) == model.RUNNING)
        states = [e["state"] for e in store.list_events(job_id)]
        for expected in (model.QUEUED, model.KEYED, model.KEYED,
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
            self.settle(lambda: self.state_of(next_job) == model.KEYED),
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
        keys = store.get_wrapped_key(job_id)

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
        keys = store.get_wrapped_key(job_id)

        bundle = self.scheduler._build_bundle(job, keys)["payload"]
        self.assertNotIn("outputWrappedKey", bundle,
                         "an unusable output key must be withheld, not half-sent")

    def test_bundle_carries_config_and_wrapped_key(self):
        job_id = self.create_job("user-a")
        self.pump(3)
        self.supply_key(job_id)
        job = store.get_job(job_id)
        keys = store.get_wrapped_key(job_id)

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
        # No spare, so the fleet does not immediately power the TEE back up and
        # the reconciliation being tested here stays visible.
        config.WARM_SPARE = 0
        store.update_tee("tee-1", power_state="deallocating")
        self.mocks[0].stop()  # a deallocated TEE stops answering

        self.pump(2)
        self.assertEqual(store.get_tee("tee-1")["power_state"], "deallocated")
        self.assertEqual([t["tee_id"] for t in store.startable_tees()], ["tee-1"],
                         "a deallocated TEE must be eligible to start again")

    def test_an_unreadable_control_plane_does_not_overwrite_a_known_state(self):
        # `power_state` returns "unknown" both for a genuinely unrecognised
        # state and for an ARM call that failed. Writing that down replaces a
        # state we know with one we don't, on evidence that is really about the
        # control plane rather than the machine.
        self.reported_power = "unknown"
        store.update_tee("tee-1", power_state="deallocating")
        self.mocks[0].stop()

        self.pump(2)
        self.assertEqual(store.get_tee("tee-1")["power_state"], "deallocating")

    def test_a_freshly_booted_tee_gets_a_fresh_idle_clock(self):
        # `idle_since` decides which machine is trimmed first. A TEE that has
        # just come back up still carries the value from before it was powered
        # off, which reads as the longest-idle machine in the fleet — so a new
        # spare would be the first one deallocated and the fleet would
        # power-cycle instead of settling.
        stale = store.now() - 9_000
        store.update_tee("tee-1", power_state="starting", idle_since=stale)

        self.pump(2)
        self.assertGreater(store.get_tee("tee-1")["idle_since"], stale,
                           "a booted TEE has not been idle since before its reboot")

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


class PowerTestCase(unittest.TestCase):
    """Fleet sizing with no enclaves and no Azure — just the arithmetic.

    `_manage_power` is called directly rather than pumped, because every case
    here is about what one tick decides from one fleet state. Running the loop
    would add timing to tests whose whole point is that the decision is a pure
    function of the registry.
    """

    fleet_size = 5

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="p3dx-power-")
        store.DB_PATH = os.path.join(self.tmp, "jobs.db")
        spool.SPOOL_ROOT = os.path.join(self.tmp, "spool")
        store._local.__dict__.clear()
        store.init_db()
        spool.ensure_root()

        config.WARM_SPARE = 1
        config.IDLE_DEALLOCATE_SECONDS = 0
        config.BOOT_DEADLINE_SECONDS = 300
        config.START_RETRY_SECONDS = 60

        self.scheduler = Scheduler(COMPOSE_URLS)
        for i in range(self.fleet_size):
            store.upsert_tee(f"tee-{i + 1}", f"http://10.0.0.{i + 1}:4000",
                             azure_vm_id=f"/vm/tee-{i + 1}")

        self.started: list[str] = []
        self.deallocated: list[str] = []
        self.arm_state: dict[str, str] = {}
        self.start_error: Exception | None = None

        def fake_start(vm_id):
            self.started.append(vm_id)
            if self.start_error:
                raise self.start_error

        for name, fn in (
            ("start", fake_start),
            ("deallocate", self.deallocated.append),
            ("power_state", lambda vm_id: self.arm_state.get(vm_id, "unknown")),
        ):
            p = patch.object(azure_compute, name, side_effect=fn)
            p.start()
            self.addCleanup(p.stop)

        self.addCleanup(store._local.__dict__.clear)
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)

    # ── fixtures ──────────────────────────────────────────────────────────────

    def tee(self, tee_id: str, power: str, health: str = "ok",
            enabled: int = 1, idle_ago: int = 60) -> None:
        store.update_tee(tee_id, power_state=power, health=health, enabled=enabled,
                         idle_since=store.now() - idle_ago)

    def fleet(self, *powers: str) -> None:
        """Set tee-1..tee-N from positional power states; the rest deallocated."""
        for i in range(self.fleet_size):
            self.tee(f"tee-{i + 1}",
                     powers[i] if i < len(powers) else "deallocated")

    def job(self, state: str, tee_id: str | None = None) -> str:
        """A job in an arbitrary state.

        Written straight to the row rather than walked through the FSM: these
        tests are about how the fleet sizes itself around work, not about how
        work reaches that state, and the transitions are covered elsewhere.
        """
        job_id = store.create_job("user-a", "skald", "blob")
        store.connect().execute(
            "UPDATE jobs SET state = ?, tee_id = ? WHERE job_id = ?",
            (state, tee_id, job_id),
        )
        return job_id

    def started_tees(self) -> list[str]:
        return [vm.rsplit("/", 1)[1] for vm in self.started]

    def deallocated_tees(self) -> list[str]:
        return [vm.rsplit("/", 1)[1] for vm in self.deallocated]


class TestWarmSpare(PowerTestCase):
    """A queued job must never wait on a cold boot.

    desired = min(enabled fleet size, in_use + queued + WARM_SPARE)
    """

    def test_an_idle_fleet_keeps_exactly_one_tee_running(self):
        self.fleet()  # all deallocated
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-1"],
                         "an empty queue should still hold one machine ready")

    def test_the_spare_is_not_ordered_twice_while_it_boots(self):
        # Edge 2: boot takes ~90s and the tick is 2s, so a machine on its way up
        # must count as capacity or every tick starts another one.
        self.fleet("starting")
        self.scheduler._starting["tee-1"] = time.monotonic()
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), [])

    def test_a_busy_tee_gets_a_spare_behind_it(self):
        self.fleet("running")
        self.job(model.RUNNING, "tee-1")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-2"],
                         "one working machine plus one spare")

    def test_a_queued_job_does_not_consume_the_spare(self):
        self.fleet("running")
        self.job(model.QUEUED)
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-2"],
                         "the queued job takes the running TEE; the spare is rebuilt")

    def test_demand_is_capped_at_the_fleet_size(self):
        # Edge 1: 3 busy + 2 queued + 1 spare = 6 against a fleet of 5. No spare
        # is possible, and the scheduler must sit still rather than retry.
        self.fleet(*["running"] * 5)
        for i in range(3):
            self.job(model.RUNNING, f"tee-{i + 1}")
        self.job(model.QUEUED)
        self.job(model.QUEUED)
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), [])
        self.assertEqual(self.deallocated_tees(), [])

    def test_claiming_the_spare_starts_a_replacement(self):
        # Edge 9: falls out of the arithmetic, which is exactly why it is worth
        # asserting rather than assuming.
        self.fleet("running")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), [], "one idle TEE is already the spare")

        self.job(model.KEYED, "tee-1")  # the spare is claimed
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-2"])

    def test_warm_spare_zero_restores_scale_to_zero(self):
        config.WARM_SPARE = 0
        self.fleet("running")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), [])
        self.assertEqual(self.deallocated_tees(), ["tee-1"],
                         "with no spare configured an idle fleet powers off entirely")

    def test_a_queued_job_still_powers_on_with_no_spare(self):
        config.WARM_SPARE = 0
        self.fleet()
        self.job(model.QUEUED)
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-1"])


class TestFleetTrimming(PowerTestCase):
    """What the fleet powers off, and what it must never power off."""

    def test_the_longest_idle_tee_goes_first(self):
        # Edge 6: the survivor should be the most recently used machine, whose
        # docker layers are still warm.
        # Idle order runs *against* insertion order on purpose: with tee-1
        # inserted first and idle longest, an unordered query returns the right
        # answer by accident and the assertion proves nothing.
        self.fleet(*["running"] * 3)
        self.tee("tee-1", "running", idle_ago=100)
        self.tee("tee-2", "running", idle_ago=200)
        self.tee("tee-3", "running", idle_ago=300)
        self.scheduler._manage_power()
        self.assertEqual(self.deallocated_tees(), ["tee-3", "tee-2"],
                         "trim oldest-idle first, keep the warmest as the spare")

    def test_the_last_tee_is_never_stranded(self):
        # Edge 7: deallocation must not take the fleet below `desired`.
        self.fleet("running")
        self.scheduler._manage_power()
        self.assertEqual(self.deallocated_tees(), [])

    def test_a_busy_tee_is_never_deallocated(self):
        self.fleet("running", "running")
        self.job(model.RUNNING, "tee-1")
        self.scheduler._manage_power()
        self.assertNotIn("tee-1", self.deallocated_tees())

    def test_never_starts_and_deallocates_in_one_tick(self):
        # Edge 8: a machine that is up but unhealthy is both "not the capacity
        # we need" and "still billing". Backfill first; trim on a later tick.
        self.fleet("running")
        self.tee("tee-1", "running", health="unreachable")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-2"])
        self.assertEqual(self.deallocated_tees(), [],
                         "power-cycling within a tick is how a fleet thrashes")

    def test_an_unhealthy_tee_is_retired_once_it_is_replaced(self):
        self.fleet("running", "running")
        self.tee("tee-1", "running", health="unreachable", idle_ago=300)
        self.scheduler._manage_power()
        self.assertEqual(self.deallocated_tees(), ["tee-1"],
                         "the broken machine is surplus once a healthy one exists")

    def test_a_disabled_tee_is_never_started_and_always_trimmed(self):
        # Edge 10: a TEE taken out of the fleet is capacity by no measure, so it
        # must not be counted, started, or left running and billing.
        self.fleet()
        self.tee("tee-1", "running", enabled=0)
        self.scheduler._manage_power()
        self.assertNotIn("tee-1", self.started_tees())
        self.assertEqual(self.deallocated_tees(), ["tee-1"])
        self.assertEqual(self.started_tees(), ["tee-2"],
                         "the spare must come from an enabled machine")

    def test_a_tee_with_no_vm_id_does_not_absorb_a_deallocation(self):
        # Edge 11: dev and mock fleets have no control plane to talk to. The one
        # with no VM must not consume the surplus slot — it is the longest idle,
        # so a naive skip-in-the-loop leaves the real machine running.
        self.fleet("running", "running")
        self.tee("tee-1", "running", idle_ago=300)
        self.tee("tee-2", "running", idle_ago=100)
        store.update_tee("tee-1", azure_vm_id=None)
        self.scheduler._manage_power()
        self.assertEqual(self.deallocated_tees(), ["tee-2"])


class TestBootFailuresDoNotStarveTheFleet(PowerTestCase):
    """The two states that used to remove a machine from the fleet for good."""

    def test_a_boot_that_never_completes_is_retried_elsewhere(self):
        # Edge 3: `_starting` was only cleared by a *successful* poll, so one
        # failed boot occupied a slot in `desired` permanently and the fleet ran
        # a machine short with nothing logged as wrong.
        self.fleet("starting")
        self.scheduler._starting["tee-1"] = time.monotonic() - 400
        self.arm_state["/vm/tee-1"] = "deallocated"

        self.scheduler._manage_power()

        self.assertEqual(store.get_tee("tee-1")["power_state"], "deallocated")
        self.assertNotIn("tee-1", self.scheduler._starting)
        self.assertEqual(self.started_tees(), ["tee-2"],
                         "capacity must be found on another machine")

    def test_a_slow_boot_is_not_mistaken_for_a_failed_one(self):
        self.fleet("starting")
        self.scheduler._starting["tee-1"] = time.monotonic() - 100
        self.scheduler._manage_power()
        self.assertEqual(store.get_tee("tee-1")["power_state"], "starting")
        self.assertEqual(self.started_tees(), [])

    def test_a_starting_tee_is_adopted_after_a_restart(self):
        # The boot clock lives in memory. A restart mid-boot would otherwise
        # leave a row nothing can ever move out of 'starting'.
        self.fleet("starting")
        self.assertEqual(self.scheduler._starting, {})
        self.scheduler._manage_power()
        self.assertIn("tee-1", self.scheduler._starting)

    def test_an_unknown_power_state_can_still_be_started(self):
        # Edge 4: claiming needs 'running' and starting needed 'deallocated', so
        # 'unknown' — the schema default, and what ARM returns when it does not
        # answer — was a machine-shaped hole in the fleet.
        self.fleet("unknown")
        self.assertEqual([t["tee_id"] for t in store.startable_tees()][0], "tee-1")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-1"])

    def test_a_deallocating_tee_is_neither_counted_nor_restarted(self):
        # Edge 5: mid-deallocation is not capacity, and must settle first.
        self.fleet("deallocating")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-2"])

    def test_a_failed_start_backs_off_instead_of_spinning(self):
        # Edge 1's other half: a start that fails for a durable reason — quota,
        # a revoked role — must not become an ARM POST every two seconds.
        #
        # Falling through to the next machine within a tick is deliberate: a
        # failure is usually about one VM, and trying the alternatives is how
        # the spare gets found. What must not happen is that burst repeating on
        # the next tick two seconds later.
        self.start_error = azure_compute.ComputeError("quota exceeded")
        self.fleet()

        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-1", "tee-2", "tee-3", "tee-4", "tee-5"],
                         "one attempt per machine, looking for any that will start")

        self.scheduler._manage_power()
        self.assertEqual(len(self.started), self.fleet_size,
                         "the whole fleet is in cooldown; the tick must be silent")

    def test_the_cooldown_expires(self):
        self.start_error = azure_compute.ComputeError("transient")
        self.fleet()
        self.scheduler._manage_power()
        self.start_error = None
        config.START_RETRY_SECONDS = 0

        self.scheduler._manage_power()
        self.assertEqual(self.started_tees()[-1], "tee-1",
                         "a transient failure must not retire a machine for good")

    def test_the_fleet_is_not_permanently_startable_after_a_success(self):
        self.fleet()
        self.scheduler._manage_power()
        self.assertEqual(store.get_tee("tee-1")["power_state"], "starting")
        self.scheduler._manage_power()
        self.assertEqual(self.started_tees(), ["tee-1"], "one start, not one per tick")


class TestTheTickDoesNotWalkDeadAddresses(SchedulerTestCase):
    """A deallocated TEE must not be polled.

    Its address blackholes rather than refusing — the packets are dropped, so
    the connection runs the full identity timeout instead of failing fast. With
    a mostly-powered-off fleet that is tens of seconds of every poll cycle spent
    waiting on machines we already know are off, and `_assign` runs in the same
    tick: a job submitted during that window waits out every dead address
    before anything looks at the queue.

    Measured on the live fleet at 10s per deallocated TEE, which put 33s between
    a submission and its claim on an otherwise instant dispatch.
    """

    n_tees = 2

    def setUp(self):
        super().setUp()
        self.polled: list[str] = []
        real = Scheduler._poll_tee

        def recording(scheduler_self, tee):
            self.polled.append(tee["tee_id"])
            return real(scheduler_self, tee)

        p = patch.object(Scheduler, "_poll_tee", recording)
        p.start()
        self.addCleanup(p.stop)

    def test_a_deallocated_tee_is_not_polled(self):
        config.WARM_SPARE = 0  # do not power it back on mid-test
        store.update_tee("tee-2", power_state="deallocated")
        self.mocks[1].stop()

        self.pump(3)
        self.assertIn("tee-1", self.polled)
        self.assertNotIn("tee-2", self.polled,
                         "a machine we know is off must not cost the tick a timeout")

    def test_a_starting_tee_is_still_polled(self):
        # The path back into the registry runs through 'starting'; skipping that
        # too would mean a booted TEE never became healthy and never took a job.
        config.WARM_SPARE = 0
        store.update_tee("tee-2", power_state="starting")

        self.pump(3)
        self.assertIn("tee-2", self.polled)

    def test_a_tee_running_behind_our_back_is_noticed(self):
        """Not polling powered-off machines means nothing observes them at all,
        so a VM started outside the scheduler would stay recorded as
        deallocated: never polled, never used, and billing the whole time.

        This happened for real — the fleet was powered on by hand for a
        maintenance task and four confidential VMs ran unnoticed.
        """
        config.WARM_SPARE = 0
        config.POWER_RECONCILE_SECONDS = 0
        store.update_tee("tee-2", power_state="deallocated",
                         azure_vm_id="/vm/kanon-tee-2")
        with patch.object(azure_compute, "power_state", lambda vm_id: "running"):
            self.pump(3)
        self.assertEqual(store.get_tee("tee-2")["power_state"], "running",
                         "the control plane knew; the registry has to ask")

    def test_the_first_reconcile_is_not_delayed_by_a_full_interval(self):
        """`time.monotonic()` counts from host boot, so soon after a restart it
        is smaller than the interval and `now - 0` reads as "checked recently".
        That postponed the first check by the whole interval — precisely when
        the registry is most likely to be stale, because it has just been
        reloaded from disk."""
        config.WARM_SPARE = 0
        config.POWER_RECONCILE_SECONDS = 10_000
        store.update_tee("tee-2", power_state="deallocated",
                         azure_vm_id="/vm/kanon-tee-2")
        # A host that booted 90 seconds ago, against a 10000s interval.
        with patch.object(azure_compute, "power_state", lambda vm_id: "running"), \
             patch("jobs.scheduler.time.monotonic", lambda: 90.0):
            self.scheduler._reconcile_powered_off(store.get_tee("tee-2"), 90.0)
        self.assertEqual(store.get_tee("tee-2")["power_state"], "running")

    def test_the_control_plane_is_not_asked_on_every_tick(self):
        """The identity poll is skipped because it is expensive. Replacing it
        with an ARM call per tick would just move the cost."""
        config.WARM_SPARE = 0
        config.POWER_RECONCILE_SECONDS = 10_000
        store.update_tee("tee-2", power_state="deallocated",
                         azure_vm_id="/vm/kanon-tee-2")
        calls = []
        with patch.object(azure_compute, "power_state",
                          lambda vm_id: calls.append(vm_id) or "deallocated"):
            self.pump(4)
        self.assertLessEqual(len(calls), 1, f"asked ARM {len(calls)} times")


class TestNothingReAttestsABusyEnclave(SchedulerTestCase):
    """A token refresh must never reach an enclave that is still executing.

    `_refresh_attestation` guarded on `current_job_id`, but the case that
    matters is precisely the one where `current_job_id` is None *and* the
    enclave is still working — a job the scheduler timed out and requeued while
    the enclave kept going. `_poll_tee` marks that health='busy'; the refresh
    then ran anyway and finished by writing health='ok' over the marker set
    milliseconds earlier in the same call.

    Two consequences, both destructive: /enclave/jwt/fresh does TPM work on a
    live enclave and, by its own docstring, can regenerate the keypair; and the
    TEE becomes immediately claimable, so the next job is deployed on top of the
    running one.
    """

    n_tees = 1

    def test_a_busy_enclave_is_not_re_attested(self):
        self.mocks[0].force_busy = True
        # Inside the refresh margin, so the old code would have refreshed.
        before = store.now() + 60
        self.mocks[0].jwt_exp = before

        self.pump(3)

        self.assertEqual(store.get_tee("tee-1")["health"], "busy",
                         "the busy marker must survive the poll that set it")
        self.assertEqual(self.mocks[0].jwt_exp, before,
                         "/enclave/jwt/fresh was called on a working enclave")

    def test_a_busy_enclave_is_not_claimed_in_the_refreshing_tick(self):
        """The end the health marker exists to prevent.

        The ordering is what makes this reachable rather than theoretical.
        Within one tick: `_poll_tee` marks the enclave busy, `_refresh_attestation`
        overwrites that with 'ok', and then `_assign` — running later in the
        *same* tick — sees a healthy idle TEE and hands it the queued job.

        The job has to already be queued when that tick runs, which is why it is
        created before the first poll: after one refresh the mock's token is an
        hour out, no further refresh fires, and the window closes.
        """
        self.mocks[0].force_busy = True
        self.mocks[0].jwt_exp = store.now() + 60
        self.create_job("user-a")

        self.pump(4)

        self.assertEqual(store.get_tee("tee-1")["current_job_id"], None,
                         "a job was assigned to an enclave that is still working")


class TestTheLivenessClockDoesNotLeak(SchedulerTestCase):
    """`_last_liveness` gained one entry per job and never lost one.

    A middleware that stays up for weeks accumulates a dictionary of every job
    it has ever run. Small per entry, unbounded over time, and invisible until
    it is not.
    """

    n_tees = 1
    run_seconds = 0.05

    def test_a_finished_jobs_clock_is_dropped(self):
        config.JOB_POLL_SECONDS = 0  # poll every tick, so a clock is recorded
        job_id = self.create_job("user-a")

        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        f"job never reached RUNNING: {self.state_of(job_id)}")
        self.pump(1)  # the poll that records the clock runs at the top of a tick
        self.assertIn(job_id, self.scheduler._last_liveness,
                      "precondition: a running job is timed")

        self.assertTrue(self.settle(lambda: job_id in self.mocks_completed()),
                        "mock enclave never finished the job")
        self.scheduler.complete(job_id, "https://example.invalid/out.enc", None)
        self.pump(2)

        self.assertNotIn(job_id, self.scheduler._last_liveness,
                         "the clock outlived the job it was timing")

    def test_a_running_jobs_clock_is_kept(self):
        """Pruning must not defeat the poll interval it exists to enforce — a
        clock dropped while the job still runs means polling every tick."""
        config.JOB_POLL_SECONDS = 0
        self.mocks[0].run_seconds = 30      # still running when we look
        job_id = self.create_job("user-a")
        self.assertTrue(self.settle(lambda: self.state_of(job_id) == model.RUNNING),
                        f"job never started: {self.state_of(job_id)}")
        self.pump(3)

        self.assertIn(job_id, self.scheduler._last_liveness,
                      "a running job's clock must survive the prune")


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
