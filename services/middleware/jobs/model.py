"""Job lifecycle: states, legal transitions, and the vocabulary shared by the
store, the scheduler, and the HTTP API.

Nothing here touches the database or the network — it is the one place that
answers "what is a job allowed to do next", so that question has exactly one
answer. `assert_transition` is called on every write path; an illegal move is
a programming error, not a user error, and raises rather than 4xx-ing.

Terminology note: a job's *data key* (the AES key the browser generates and
uses to encrypt chunks) is never stored. What the database holds is that key
wrapped under this middleware's attested public key. Unlike the previous design
we CAN unwrap it — that is the point of the middleware being a TEE — but only in
memory, at dispatch, and it is zeroised immediately after being deposited into
the processing enclave over RA-TLS.
"""

from __future__ import annotations


# ── States ────────────────────────────────────────────────────────────────────

CREATED     = "CREATED"      # row exists; nothing uploaded yet
UPLOADING   = "UPLOADING"    # chunks arriving into the spool
QUEUED      = "QUEUED"       # payload complete, waiting for a TEE
# ASSIGNED and EXPIRED are gone. They existed only to model "a TEE is held while
# we wait for the browser to wrap a key for it" — a wait that cannot happen any
# more, because the browser wraps once for the middleware before the job is ever
# queued. A QUEUED job is dispatchable the instant any healthy TEE frees up.
KEYED       = "KEYED"        # a TEE is reserved and the key is in hand
DISPATCHING = "DISPATCHING"  # attesting the TEE and pushing the payload
RUNNING     = "RUNNING"      # TEE is executing
COMPLETED   = "COMPLETED"
FAILED      = "FAILED"
CANCELLED   = "CANCELLED"

TERMINAL = frozenset({COMPLETED, FAILED, CANCELLED})

#: States in which a TEE is reserved to this job and must not be handed to another.
#: The scheduler's idle-TEE query is the complement of this set — keep them in sync.
HOLDS_TEE = frozenset({KEYED, DISPATCHING, RUNNING})

#: States whose spooled ciphertext is still needed. Anything outside this set is
#: eligible for the spool sweeper.
HOLDS_SPOOL = frozenset({UPLOADING, QUEUED, KEYED, DISPATCHING, RUNNING})

_TRANSITIONS: dict[str, frozenset[str]] = {
    CREATED:     frozenset({UPLOADING, QUEUED, CANCELLED, FAILED}),
    UPLOADING:   frozenset({QUEUED, CANCELLED, FAILED}),
    QUEUED:      frozenset({KEYED, CANCELLED, FAILED}),
    KEYED:       frozenset({DISPATCHING, QUEUED, CANCELLED, FAILED}),
    DISPATCHING: frozenset({RUNNING, QUEUED, FAILED, CANCELLED}),
    # RUNNING -> QUEUED is the capped requeue after a dispatch/callback timeout.
    RUNNING:     frozenset({COMPLETED, FAILED, QUEUED, CANCELLED}),
    COMPLETED:   frozenset(),
    FAILED:      frozenset(),
    CANCELLED:   frozenset(),
}


class IllegalTransition(RuntimeError):
    def __init__(self, frm: str, to: str):
        super().__init__(f"illegal job transition {frm} -> {to}")
        self.frm, self.to = frm, to


def can_transition(frm: str, to: str) -> bool:
    return to in _TRANSITIONS.get(frm, frozenset())


def assert_transition(frm: str, to: str) -> None:
    if not can_transition(frm, to):
        raise IllegalTransition(frm, to)


# ── Ingest modes ──────────────────────────────────────────────────────────────

#: Dataset already sits in Azure Blob, encrypted; the TEE fetches it with its own
#: managed identity using URLs from the bundle. Nothing is spooled here.
INGEST_BLOB = "blob"
#: Browser uploads AES-GCM chunks to our spool; the assigned TEE receives them
#: from us at dispatch. This is the path that makes queuing possible at all.
INGEST_UPLOAD = "upload"

INGEST_MODES = frozenset({INGEST_BLOB, INGEST_UPLOAD})


def initial_state(ingest_mode: str) -> str:
    """Blob-mode jobs are runnable the moment the bundle lands, so they skip
    straight past the upload states."""
    return CREATED if ingest_mode == INGEST_UPLOAD else QUEUED


# ── Applications ──────────────────────────────────────────────────────────────

#: Keys of `compose_urls` in DPconfig.json. The middleware resolves the compose
#: URL itself rather than accepting one from the client — a caller-supplied URL
#: would let anyone run an arbitrary image inside an attested enclave.
APPLICATIONS = ("dp", "skald", "skald_dicom", "skald_image")
