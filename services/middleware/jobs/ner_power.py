"""Power the NER TEE on demand (2026-11-22).

The NER TEE is a separate confidential VM that runs the skald-fta (NER) stage
for k-anon TEEs. It is NOT part of the job fleet: it never appears in the tees
table and the scheduler never dispatches a job to it. This module only turns it
on while any job marked needs_ner is unfinished, and off again after
NER_IDLE_DEALLOCATE_SECONDS without one.

Off entirely unless NER_VM_RESOURCE_ID is set, so deploying this changes
nothing until the NER VM exists. Every failure is logged and swallowed: if the
NER TEE doesn't come up, the k-anon TEE runs skald-fta locally, as before.
"""

from __future__ import annotations

import logging
import os
import time

from jobs import azure_compute, store

log = logging.getLogger("ner_power")

NER_VM_ID = os.getenv("NER_VM_RESOURCE_ID", "").strip()
IDLE_SECONDS = int(os.getenv("NER_IDLE_DEALLOCATE_SECONDS", "900"))
#: ARM is asked for the power state at most this often.
POLL_SECONDS = int(os.getenv("NER_POWER_POLL_SECONDS", "20"))


class NerPower:
    def __init__(self, vm_id: str = NER_VM_ID):
        self.vm_id = vm_id
        self._last_needed = 0.0
        self._last_poll = 0.0

    def tick(self) -> None:
        if not self.vm_id:
            return
        try:
            self._tick(time.monotonic())
        except Exception as e:
            log.warning("NER power step failed (k-anon scheduling unaffected): %s", e)

    def _tick(self, now: float) -> None:
        if now - self._last_poll < POLL_SECONDS:
            return
        self._last_poll = now
        needed = store.count_active_needs_ner() > 0
        state = azure_compute.power_state(self.vm_id)
        if needed:
            self._last_needed = now
            if state not in ("running", "starting"):
                azure_compute.start(self.vm_id)
                log.warning("NER TEE starting for a needs_ner job (was %s)", state)
            return
        if state != "running":
            return
        if not self._last_needed:
            # Running with no record of why (e.g. after a middleware restart):
            # start the idle clock now rather than leave it on forever.
            self._last_needed = now
            return
        if now - self._last_needed >= IDLE_SECONDS:
            azure_compute.deallocate(self.vm_id)
            self._last_needed = 0.0
            log.warning("NER TEE deallocated after %ds with no needs_ner job", IDLE_SECONDS)
