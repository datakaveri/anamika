"""Fleet definition and scheduler tunables.

The fleet lives in `fleet.json` (gitignored — it carries Azure resource IDs)
rather than in env vars, because it is a list of records and env flattening a
list is how you end up with TEE_3_BASE_URL typos nobody notices until a job is
dispatched into the void. `fleet.example.json` documents the shape.
"""

from __future__ import annotations

import json
import logging
import os

_HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLEET_PATH = os.getenv("FLEET_CONFIG_PATH", os.path.join(_HERE, "fleet.json"))

# ── Scheduler tunables ────────────────────────────────────────────────────────

TICK_SECONDS = float(os.getenv("SCHED_TICK_SECONDS", "2"))

#: Port the processing enclaves serve RA-TLS on. The middleware attests the
#: enclave over this channel and re-keys the job for it at dispatch; nothing
#: else uses it, and the fleet NSG should allow it only from this subnet.
RATLS_PORT = int(os.getenv("RATLS_PORT", "4443"))

#: How often to ask a running enclave whether it is still alive.
#: Anonymisation legitimately runs for hours, so a running job is judged on
#: *liveness*, not elapsed time — each successful poll that shows the pipeline
#: in flight resets the stall clock below.
JOB_POLL_SECONDS = int(os.getenv("SCHED_JOB_POLL_SECONDS", "300"))

#: Fail a RUNNING job only after this long with no sign of life — no completion
#: callback and no successful liveness poll. This is a dead-TEE detector, not a
#: runtime budget: a job that has been computing for six hours and still answers
#: its status poll is healthy and is left alone.
JOB_STALL_SECONDS = int(os.getenv("SCHED_JOB_STALL_SECONDS", "3600"))

#: Absolute ceiling on total runtime regardless of liveness. Disabled by default
#: (0) precisely because jobs can legitimately run for hours; set it only if a
#: runaway pipeline ever needs bounding.
JOB_MAX_RUNTIME_SECONDS = int(os.getenv("SCHED_JOB_MAX_RUNTIME_SECONDS", "0"))

#: A CREATED/UPLOADING job the browser abandoned mid-upload.
UPLOAD_TTL_SECONDS = int(os.getenv("SCHED_UPLOAD_TTL_SECONDS", "1800"))

#: Requeue budget. A job that has failed dispatch or timed out this many times
#: is failed for good rather than cycling through the fleet poisoning each TEE
#: it touches.
MAX_ATTEMPTS = int(os.getenv("SCHED_MAX_ATTEMPTS", "3"))

#: Idle time before a TEE is deallocated. Long enough that back-to-back jobs
#: from the same user do not pay cold start twice.
IDLE_DEALLOCATE_SECONDS = int(os.getenv("SCHED_IDLE_DEALLOCATE_SECONDS", "600"))

#: How many TEEs to keep powered on beyond what the current workload needs, so a
#: submitted job dispatches immediately instead of waiting out a 60-90s Azure
#: cold boot. The scheduler holds the fleet at
#:
#:     desired = min(enabled fleet size, in_use + queued + WARM_SPARE)
#:
#: The cost is exactly this many confidential VMs running continuously. Setting
#: it to 0 restores pure scale-to-zero — the fleet then powers on only in
#: response to a queued job, which is what it did before the spare existed.
WARM_SPARE = int(os.getenv("SCHED_WARM_SPARE", "1"))

#: How long a TEE may sit in 'starting' before we stop counting it as capacity
#: on the way up. A boot that never completes would otherwise occupy a slot in
#: `desired` forever, and the fleet would quietly run one machine short per
#: failed boot with nothing to show for it. Azure cold boot is ~60-90s; this is
#: generous enough that a slow boot is never mistaken for a failed one.
BOOT_DEADLINE_SECONDS = int(os.getenv("SCHED_BOOT_DEADLINE_SECONDS", "300"))

#: Cooldown before retrying a TEE whose ARM start call failed. A rejection that
#: is not going to clear on its own — a quota limit, a revoked role — would
#: otherwise be retried on every tick, which is an ARM POST every couple of
#: seconds until someone notices the throttling.
START_RETRY_SECONDS = int(os.getenv("SCHED_START_RETRY_SECONDS", "60"))

#: Registry poll interval per TEE.
IDENTITY_POLL_SECONDS = int(os.getenv("SCHED_IDENTITY_POLL_SECONDS", "30"))

#: How often to ask the control plane about a TEE we believe is powered off.
#:
#: We do not identity-poll those — their addresses blackhole, and waiting out
#: the timeout on every one of them is what used to block the tick. But without
#: *some* check, a VM started outside the scheduler (an operator, a script, a
#: half-finished maintenance window) stays invisible: recorded as deallocated,
#: never polled, never used, and billing the whole time. Asking ARM is cheap —
#: it answers rather than dropping the packet — so this closes the drift at a
#: cost the tick can afford, on a much slower cadence than the identity poll.
POWER_RECONCILE_SECONDS = int(os.getenv("SCHED_POWER_RECONCILE_SECONDS", "300"))


def load_fleet() -> list[dict]:
    """Read `fleet.json`.

    Returns [] when absent, so the service still starts and serves /health with
    an empty fleet — an operator who forgot the file gets "no TEEs configured"
    on the fleet endpoint rather than a crash loop at import.
    """
    if not os.path.exists(FLEET_PATH):
        logging.warning("fleet config not found at %s — starting with an empty fleet", FLEET_PATH)
        return []
    try:
        with open(FLEET_PATH) as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        raise RuntimeError(f"fleet config at {FLEET_PATH} is unreadable: {e}") from e

    fleet = data.get("tees", data if isinstance(data, list) else [])
    for entry in fleet:
        missing = {"tee_id", "base_url"} - entry.keys()
        if missing:
            raise RuntimeError(f"fleet entry {entry!r} is missing {sorted(missing)}")
    return fleet


#: Reference values the middleware checks every processing enclave against.
#: Absent by default — see the note on Scheduler._reference and plan risk R3.
FLEET_REFERENCE_PATH = os.getenv(
    "FLEET_REFERENCE_PATH", os.path.join(_HERE, "fleet-reference.json")
)


def load_fleet_reference():
    """Reference values for the processing fleet, or None if unpublished.

    Returns None rather than raising when the file is missing: the fleet has to
    be able to run before its reference values exist, which is the situation
    during bring-up and after any enclave code change. `attest.py` is the one
    that decides what None means, and it warns on every single use rather than
    letting an unmeasured verification pass quietly.
    """
    if not os.path.exists(FLEET_REFERENCE_PATH):
        logging.warning(
            "no fleet reference values at %s — enclaves will be verified as "
            "genuine SEV-SNP but NOT as ours running our code",
            FLEET_REFERENCE_PATH,
        )
        return None
    import attest
    try:
        with open(FLEET_REFERENCE_PATH) as fh:
            return attest.ReferenceValues.from_json(fh.read())
    except Exception as e:
        # 2026-11-22: an unreadable reference file used to raise here, inside
        # the scheduler's constructor, and the middleware would not start.
        # Fall back to hardware-only verification and say so loudly.
        logging.error("fleet reference values at %s are unusable (%s); verifying hardware only",
                      FLEET_REFERENCE_PATH, e)
        return None
