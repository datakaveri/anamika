"""Job lifecycle: states, legal transitions, and the vocabulary shared by the
store, the scheduler, and the HTTP API.

Nothing here touches the database or the network — it is the one place that
answers "what is a job allowed to do next", so that question has exactly one
answer. `assert_transition` is called on every write path; an illegal move is
a programming error, not a user error, and raises rather than 4xx-ing.

Terminology note: a job's *data key* (the AES key the browser generates and
uses to encrypt chunks) never appears here or anywhere else in this service.
What we store is the key already wrapped under a TEE's public key — opaque
bytes we cannot unwrap. See jobs/store.py:put_wrapped_key.
"""

from __future__ import annotations


# ── States ────────────────────────────────────────────────────────────────────

CREATED     = "CREATED"      # row exists; nothing uploaded yet
UPLOADING   = "UPLOADING"    # chunks arriving into the spool
QUEUED      = "QUEUED"       # payload complete, waiting for a TEE
ASSIGNED    = "ASSIGNED"     # a TEE is reserved; waiting for the browser's wrapped key
KEYED       = "KEYED"        # wrapped key received; ready to dispatch
DISPATCHING = "DISPATCHING"  # pushing payload to the TEE
RUNNING     = "RUNNING"      # TEE is executing
COMPLETED   = "COMPLETED"
FAILED      = "FAILED"
EXPIRED     = "EXPIRED"      # browser never supplied the wrapped key in time
CANCELLED   = "CANCELLED"

TERMINAL = frozenset({COMPLETED, FAILED, EXPIRED, CANCELLED})

#: States in which a TEE is reserved to this job and must not be handed to another.
#: The scheduler's idle-TEE query is the complement of this set — keep them in sync.
HOLDS_TEE = frozenset({ASSIGNED, KEYED, DISPATCHING, RUNNING})

#: States whose spooled ciphertext is still needed. Anything outside this set is
#: eligible for the spool sweeper.
HOLDS_SPOOL = frozenset({UPLOADING, QUEUED, ASSIGNED, KEYED, DISPATCHING, RUNNING})

_TRANSITIONS: dict[str, frozenset[str]] = {
    CREATED:     frozenset({UPLOADING, QUEUED, CANCELLED, FAILED}),
    UPLOADING:   frozenset({QUEUED, CANCELLED, FAILED}),
    # QUEUED -> KEYED skips ASSIGNED entirely: when the browser wrapped at
    # submit, there is nothing to wait for and the job is dispatchable the
    # moment a TEE it holds a key for comes free.
    QUEUED:      frozenset({ASSIGNED, KEYED, CANCELLED, FAILED}),
    # ASSIGNED -> QUEUED is the requeue path when a TEE dies before dispatch.
    ASSIGNED:    frozenset({KEYED, QUEUED, EXPIRED, CANCELLED, FAILED}),
    KEYED:       frozenset({DISPATCHING, QUEUED, CANCELLED, FAILED}),
    DISPATCHING: frozenset({RUNNING, QUEUED, FAILED, CANCELLED}),
    # RUNNING -> QUEUED is the capped requeue after a dispatch/callback timeout.
    RUNNING:     frozenset({COMPLETED, FAILED, QUEUED, CANCELLED}),
    COMPLETED:   frozenset(),
    FAILED:      frozenset(),
    EXPIRED:     frozenset(),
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
