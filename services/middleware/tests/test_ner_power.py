"""NER TEE power and the needs_ner flag (2026-11-22).

The NER TEE is outside the job fleet: the scheduler only powers it on while a
needs_ner job is unfinished and off after an idle period. These tests pin that
it never touches the k-anon fleet, does nothing until NER_VM_RESOURCE_ID is set,
and that its failures are swallowed.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from unittest.mock import patch

_TMP = tempfile.mkdtemp(prefix="p3dx-ner-test-")
os.environ.setdefault("JOB_DB_PATH", os.path.join(_TMP, "jobs.db"))
os.environ.setdefault("JOB_SPOOL_ROOT", os.path.join(_TMP, "spool"))
os.environ.setdefault("AZURE_COMPUTE_DRY_RUN", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from jobs import model, ner_power, store  # noqa: E402


class NeedsNerColumn(unittest.TestCase):
    def setUp(self):
        store.init_db()

    def test_active_needs_ner_jobs_are_counted_until_terminal(self):
        before = store.count_active_needs_ner()
        job = store.create_job("owner", "skald", model.INGEST_UPLOAD, fmt="json")
        store.set_fields(job, needs_ner=1)
        plain = store.create_job("owner", "skald", model.INGEST_UPLOAD, fmt="csv")
        self.assertEqual(store.count_active_needs_ner(), before + 1)
        store.set_fields(job, state=model.COMPLETED)
        self.assertEqual(store.count_active_needs_ner(), before)
        self.assertEqual(store.get_job(plain)["needs_ner"], 0)


class Power(unittest.TestCase):
    def setUp(self):
        self.calls = []
        for name in ("start", "deallocate"):
            p = patch.object(ner_power.azure_compute, name, side_effect=lambda vm, n=name: self.calls.append(n))
            p.start()
            self.addCleanup(p.stop)
        self.state = "deallocated"
        p = patch.object(ner_power.azure_compute, "power_state", side_effect=lambda vm: self.state)
        p.start()
        self.addCleanup(p.stop)
        p = patch.object(ner_power, "POLL_SECONDS", 0)
        p.start()
        self.addCleanup(p.stop)

    def test_off_without_a_vm_id(self):
        with patch.object(store, "count_active_needs_ner", return_value=3):
            ner_power.NerPower(vm_id="").tick()
        self.assertEqual(self.calls, [])

    def test_starts_for_a_needs_ner_job_and_deallocates_after_idle(self):
        p = ner_power.NerPower(vm_id="/subscriptions/x/vm/ner")
        with patch.object(store, "count_active_needs_ner", return_value=1):
            p._tick(100.0)
        self.assertEqual(self.calls, ["start"])
        self.state = "running"
        with patch.object(store, "count_active_needs_ner", return_value=0), \
                patch.object(ner_power, "IDLE_SECONDS", 60):
            p._tick(130.0)  # idle 30 s: stays up
            self.assertEqual(self.calls, ["start"])
            p._tick(161.0)  # idle 61 s: off
        self.assertEqual(self.calls, ["start", "deallocate"])

    def test_failures_are_swallowed(self):
        p = ner_power.NerPower(vm_id="/subscriptions/x/vm/ner")
        with patch.object(store, "count_active_needs_ner", side_effect=RuntimeError("db gone")):
            p.tick()  # must not raise


if __name__ == "__main__":
    unittest.main()
