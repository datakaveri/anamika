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

#: How long an ASSIGNED job waits for the browser to post its wrapped key before
#: we expire it and give the TEE to someone else. Generous, because the user may
#: be re-reading the attestation panel — but bounded, because a closed tab must
#: not hold a confidential VM indefinitely.
KEY_TTL_SECONDS = int(os.getenv("SCHED_KEY_TTL_SECONDS", "600"))

#: Wall-clock ceiling on a RUNNING job with no completion callback. The enclave
#: pipeline itself is the slow part; this only catches a dead TEE.
JOB_TIMEOUT_SECONDS = int(os.getenv("SCHED_JOB_TIMEOUT_SECONDS", "3600"))

#: A CREATED/UPLOADING job the browser abandoned mid-upload.
UPLOAD_TTL_SECONDS = int(os.getenv("SCHED_UPLOAD_TTL_SECONDS", "1800"))

#: Requeue budget. A job that has failed dispatch or timed out this many times
#: is failed for good rather than cycling through the fleet poisoning each TEE
#: it touches.
MAX_ATTEMPTS = int(os.getenv("SCHED_MAX_ATTEMPTS", "3"))

#: Idle time before a TEE is deallocated. Long enough that back-to-back jobs
#: from the same user do not pay cold start twice.
IDLE_DEALLOCATE_SECONDS = int(os.getenv("SCHED_IDLE_DEALLOCATE_SECONDS", "600"))

#: Re-attest when a TEE's MAA JWT has less than this left. The browser verifies
#: `exp`, so handing out a nearly-expired token means the user fails validation
#: through no fault of their own.
JWT_REFRESH_MARGIN_SECONDS = int(os.getenv("SCHED_JWT_REFRESH_MARGIN", "900"))

#: Registry poll interval per TEE.
IDENTITY_POLL_SECONDS = int(os.getenv("SCHED_IDENTITY_POLL_SECONDS", "30"))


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
