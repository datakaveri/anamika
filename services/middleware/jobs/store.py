"""SQLite job store.

Deliberately a thin repository over raw SQL rather than an ORM: the only query
that is hard here is the atomic TEE claim, and that one needs exact control over
transaction semantics. Everything else is CRUD.

Concurrency model. Gunicorn runs one process with several threads, plus the
scheduler thread. SQLite connections are not thread-safe, so each thread gets
its own via threading.local(). WAL lets readers run while the scheduler writes.
The one place two threads genuinely race — assigning an idle TEE to a queued job
— is serialised with BEGIN IMMEDIATE, which takes the write lock up front rather
than optimistically and failing at COMMIT.

Nothing in this module can decrypt anything it stores. See jobs/schema.sql.
"""

from __future__ import annotations

import json
import logging
import os
import sqlite3
import threading
import time
import uuid
from typing import Any, Iterable

from jobs import model

DB_PATH = os.getenv("JOB_DB_PATH", "/var/lib/p3dx-buffer/jobs.db")
#: SQLite's default is to fail immediately when the write lock is held. The
#: scheduler's claim transaction is short, so waiting briefly is far better than
#: surfacing "database is locked" to a user mid-upload.
BUSY_TIMEOUT_MS = int(os.getenv("JOB_DB_BUSY_TIMEOUT_MS", "5000"))

_local = threading.local()


def _schema_path() -> str:
    return os.path.join(os.path.dirname(__file__), "schema.sql")


def connect() -> sqlite3.Connection:
    """Return this thread's connection, creating and initialising it on first use."""
    conn = getattr(_local, "conn", None)
    if conn is not None:
        return conn

    directory = os.path.dirname(DB_PATH)
    if directory:
        os.makedirs(directory, exist_ok=True)

    conn = sqlite3.connect(DB_PATH, timeout=BUSY_TIMEOUT_MS / 1000.0)
    conn.row_factory = sqlite3.Row
    # isolation_level=None: we manage transactions explicitly. The implicit
    # behaviour would open a transaction on the first write and hold it until an
    # arbitrary later commit, which is exactly wrong for a long-lived thread.
    conn.isolation_level = None
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS}")
    _local.conn = conn
    return conn


def init_db() -> None:
    """Apply the schema, then migrate a database created by an older build.

    Idempotent — every schema statement is CREATE ... IF NOT EXISTS. But that is
    exactly why a migration step is needed: `CREATE TABLE IF NOT EXISTS` silently
    does nothing when the table exists with the *old* columns, so a service
    deployed over an existing database comes up looking healthy and then fails
    on the first write with "no such column". That is a bad way to find out.
    """
    conn = connect()
    with open(_schema_path()) as f:
        conn.executescript(f.read())
    _migrate(conn)


def _migrate(conn: sqlite3.Connection) -> None:
    """Bring an older `jobs` table up to the current shape.

    Only additive: columns are added, never dropped. Leaving the retired ones
    (`key_deadline`) in place costs a few bytes per row and avoids the
    table-rebuild dance SQLite needs for a DROP COLUMN — and nothing reads them.
    """
    existing = {row["name"] for row in conn.execute("PRAGMA table_info(jobs)")}
    # needs_ner (2026-11-22): the UI marks a job whose free text goes through
    # NER, so the scheduler can boot the NER TEE alongside its k-anon TEE.
    for column, decl in (("wrapped_key", "BLOB"), ("output_wrapped_key", "BLOB"),
                         ("result_json", "TEXT"), ("needs_ner", "INTEGER DEFAULT 0")):
        if column not in existing:
            conn.execute(f"ALTER TABLE jobs ADD COLUMN {column} {decl}")
            logging.warning("migrated jobs table: added %s", column)

    # Jobs from the old design carry keys wrapped for a *processing enclave*, in
    # a table that no longer has a reader. The middleware cannot open those —
    # they were wrapped under a key it never held — so there is nothing to
    # migrate and no way to rescue them. Say so rather than leaving the rows to
    # look like usable state.
    legacy = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='job_wrapped_keys'"
    ).fetchone()
    if legacy:
        stranded = conn.execute("SELECT COUNT(*) AS n FROM job_wrapped_keys").fetchone()["n"]
        if stranded:
            logging.warning(
                "%d wrapped key(s) from the previous per-TEE design cannot be "
                "migrated — they were wrapped for enclave keys this middleware "
                "never held. Those jobs must be re-submitted.", stranded
            )
        conn.execute("DROP TABLE job_wrapped_keys")


def now() -> int:
    return int(time.time())


def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row is not None else None


# ── Events ────────────────────────────────────────────────────────────────────

def add_event(job_id: str, state: str, detail: str | None = None) -> None:
    connect().execute(
        "INSERT INTO job_events (job_id, ts, state, detail) VALUES (?, ?, ?, ?)",
        (job_id, now(), state, detail),
    )


def list_events(job_id: str) -> list[dict[str, Any]]:
    rows = connect().execute(
        "SELECT ts, state, detail FROM job_events WHERE job_id = ? ORDER BY id", (job_id,)
    ).fetchall()
    return [dict(r) for r in rows]


# ── Jobs ──────────────────────────────────────────────────────────────────────

def create_job(
    owner_sub: str,
    application: str,
    ingest_mode: str,
    *,
    fmt: str | None = None,
    total_bytes: int | None = None,
    chunk_size: int | None = None,
    chunk_count: int | None = None,
) -> str:
    job_id = str(uuid.uuid4())
    state = model.initial_state(ingest_mode)
    ts = now()
    connect().execute(
        """INSERT INTO jobs (job_id, owner_sub, application, ingest_mode, state,
                             format, total_bytes, chunk_size, chunk_count,
                             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (job_id, owner_sub, application, ingest_mode, state,
         fmt, total_bytes, chunk_size, chunk_count, ts, ts),
    )
    add_event(job_id, state, "created")
    return job_id


def get_job(job_id: str) -> dict[str, Any] | None:
    return _row_to_dict(
        connect().execute("SELECT * FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
    )


def list_jobs(owner_sub: str, limit: int = 50) -> list[dict[str, Any]]:
    rows = connect().execute(
        """SELECT job_id, application, ingest_mode, state, tee_id, output_url,
                  error, created_at, finished_at, filename
           FROM jobs WHERE owner_sub = ? ORDER BY created_at DESC LIMIT ?""",
        (owner_sub, limit),
    ).fetchall()
    return [dict(r) for r in rows]


# -- Feedback ------------------------------------------------------------------

def add_feedback(
    *,
    reporter_sub: str,
    subject: str,
    category: str,
    description: str,
    report: str,
    context_json: str | None,
) -> int:
    """Record an issue report. Returns its id.

    Written before any delivery is attempted, so a report survives a mail
    transport that is missing, misconfigured or down.
    """
    cur = connect().execute(
        """INSERT INTO feedback (reporter_sub, created_at, subject, category,
                                 description, report, context_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (reporter_sub, now(), subject, category, description, report, context_json),
    )
    return int(cur.lastrowid)


def mark_feedback_delivered(feedback_id: int, how: str) -> None:
    connect().execute(
        "UPDATE feedback SET delivered = ? WHERE id = ?", (how, feedback_id)
    )


def list_feedback(limit: int = 50) -> list[dict[str, Any]]:
    """Newest reports first. For operators reading the box, not a public route."""
    rows = connect().execute(
        """SELECT id, reporter_sub, created_at, subject, category, description,
                  delivered
           FROM feedback ORDER BY created_at DESC LIMIT ?""",
        (limit,),
    ).fetchall()
    return [dict(r) for r in rows]


def delete_jobs_for_owner(owner_sub: str) -> int:
    """Erase this owner's finished jobs. Returns how many were removed.

    Only TERMINAL jobs go. A row the scheduler is still driving is live state,
    not history: deleting it would strand the run with nowhere to report back
    and no way for the owner to see what became of it.

    job_chunks cascades via its foreign key. job_events does NOT have one, so it
    is cleared explicitly -- otherwise every clear leaves orphaned event rows
    behind that nothing can reach and nothing will ever clean up.

    Scoped to owner_sub, so a caller can only ever erase their own history.
    """
    conn = connect()
    terminal = tuple(model.TERMINAL)
    marks_t = ",".join("?" * len(terminal))
    rows = conn.execute(
        f"SELECT job_id FROM jobs WHERE owner_sub = ? AND state IN ({marks_t})",
        (owner_sub, *terminal),
    ).fetchall()
    job_ids = [r["job_id"] for r in rows]
    if not job_ids:
        return 0

    marks = ",".join("?" * len(job_ids))
    with conn:
        conn.execute(f"DELETE FROM job_events WHERE job_id IN ({marks})", job_ids)
        conn.execute(f"DELETE FROM jobs WHERE job_id IN ({marks})", job_ids)
    logging.info("cleared %d job(s) of history", len(job_ids))
    return len(job_ids)


def set_state(job_id: str, to: str, *, detail: str | None = None, **fields: Any) -> None:
    """Move a job to `to`, writing an audit event and any extra columns.

    Raises IllegalTransition if the move is not allowed from the current state.
    Callers that race (two threads cancelling the same job) should catch it.
    """
    conn = connect()
    row = conn.execute("SELECT state FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
    if row is None:
        raise KeyError(job_id)
    model.assert_transition(row["state"], to)

    fields["state"] = to
    fields["updated_at"] = now()
    if to in model.TERMINAL:
        fields.setdefault("finished_at", now())

    assignments = ", ".join(f"{k} = ?" for k in fields)
    conn.execute(
        f"UPDATE jobs SET {assignments} WHERE job_id = ?", (*fields.values(), job_id)
    )
    add_event(job_id, to, detail)


def set_fields(job_id: str, **fields: Any) -> None:
    """Update columns without a state change (upload progress, digest root...).

    Called with NO fields it still writes `updated_at`, and that is the whole
    point of the no-argument form: two callers use it purely to say "this job is
    making progress, do not reap it" — the liveness poll in the scheduler and the
    chunk receiver. It used to return early when `fields` was empty, so neither
    ever moved `updated_at`, the stall clock never reset, and **every** RUNNING
    job was killed at JOB_STALL_SECONDS whether alive or not — with any upload
    longer than UPLOAD_TTL_SECONDS failed mid-flight for the same reason.

    The test suite could not see it: it sets JOB_POLL_SECONDS = 0, which makes
    the liveness poll always due, so the stall branch that depends on this never
    runs.
    """
    fields["updated_at"] = now()
    assignments = ", ".join(f"{k} = ?" for k in fields)
    connect().execute(
        f"UPDATE jobs SET {assignments} WHERE job_id = ?", (*fields.values(), job_id)
    )


def bump_attempts(job_id: str) -> int:
    conn = connect()
    conn.execute("UPDATE jobs SET attempts = attempts + 1 WHERE job_id = ?", (job_id,))
    return conn.execute(
        "SELECT attempts FROM jobs WHERE job_id = ?", (job_id,)
    ).fetchone()["attempts"]


def jobs_in_state(state: str, limit: int = 100) -> list[dict[str, Any]]:
    rows = connect().execute(
        "SELECT * FROM jobs WHERE state = ? ORDER BY created_at LIMIT ?", (state, limit)
    ).fetchall()
    return [dict(r) for r in rows]


def jobs_stalled_in(state: str, older_than: int) -> list[dict[str, Any]]:
    """Jobs sitting in `state` with no update for `older_than` seconds."""
    rows = connect().execute(
        "SELECT * FROM jobs WHERE state = ? AND updated_at < ?", (state, now() - older_than)
    ).fetchall()
    return [dict(r) for r in rows]


def queue_position(job_id: str) -> int | None:
    """1-based position among QUEUED jobs, or None if not queued.

    Surfaced to the UI: with wrap-at-assignment the user has to keep their tab
    open, so telling them how long that will be is not a nicety.
    """
    row = connect().execute(
        """SELECT COUNT(*) + 1 AS pos FROM jobs
           WHERE state = ?
             AND created_at < (SELECT created_at FROM jobs WHERE job_id = ?)""",
        (model.QUEUED, job_id),
    ).fetchone()
    job = get_job(job_id)
    if job is None or job["state"] != model.QUEUED:
        return None
    return row["pos"]


# ── Chunks ────────────────────────────────────────────────────────────────────

def record_chunk(job_id: str, index: int, sha256: str, nbytes: int,
                 plaintext_sha256: str | None = None) -> None:
    """Note a verified chunk. Idempotent so a client retry after a dropped
    response overwrites rather than duplicating.

    `sha256` is over the ciphertext and is what we verified on arrival.
    `plaintext_sha256` is the client's commitment to the decrypted content — we
    cannot check it, only carry it to the enclave, which can.
    """
    connect().execute(
        """INSERT INTO job_chunks (job_id, idx, sha256, plaintext_sha256, bytes, received_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(job_id, idx) DO UPDATE SET
               sha256 = excluded.sha256,
               plaintext_sha256 = excluded.plaintext_sha256,
               bytes = excluded.bytes,
               received_at = excluded.received_at""",
        (job_id, index, sha256, plaintext_sha256, nbytes, now()),
    )


def received_chunks(job_id: str) -> list[int]:
    rows = connect().execute(
        "SELECT idx FROM job_chunks WHERE job_id = ? ORDER BY idx", (job_id,)
    ).fetchall()
    return [r["idx"] for r in rows]


def chunk_digests(job_id: str) -> list[str]:
    """Per-chunk PLAINTEXT digests in index order — the input to the digest root.

    Plaintext, not ciphertext: the enclave rebuilds the root from what it
    decrypted, so a root over ciphertext digests would never match.
    """
    rows = connect().execute(
        "SELECT plaintext_sha256 FROM job_chunks WHERE job_id = ? ORDER BY idx", (job_id,)
    ).fetchall()
    return [r["plaintext_sha256"] for r in rows]


def spooled_bytes(job_id: str) -> int:
    row = connect().execute(
        "SELECT COALESCE(SUM(bytes), 0) AS n FROM job_chunks WHERE job_id = ?", (job_id,)
    ).fetchone()
    return row["n"]


# ── Wrapped keys ──────────────────────────────────────────────────────────────

def put_wrapped_key(
    job_id: str,
    wrapped_key: bytes,
    output_wrapped_key: bytes | None,
) -> None:
    """Store the data and output keys as wrapped by the browser under THIS
    middleware's attested public key.

    One pair per job, not one per TEE. The browser wraps for a party that
    already exists — us — rather than for an enclave the scheduler has not
    chosen yet, so there is nothing to key by TEE and nothing to re-wrap when
    the job moves between machines.
    """
    connect().execute(
        """UPDATE jobs SET wrapped_key = ?, output_wrapped_key = ?, updated_at = ?
           WHERE job_id = ?""",
        (wrapped_key, output_wrapped_key, now(), job_id),
    )


def get_wrapped_key(job_id: str) -> dict[str, Any] | None:
    """The wrapped keys for a job, or None if the browser has not sent them."""
    row = _row_to_dict(
        connect().execute(
            "SELECT wrapped_key, output_wrapped_key FROM jobs WHERE job_id = ?",
            (job_id,),
        ).fetchone()
    )
    if row is None or row["wrapped_key"] is None:
        return None
    return row


def put_result(job_id: str, result: Any) -> None:
    """Store the enclave's status payload for a finished run.

    Written from the completion callback, which is the last moment this data
    exists anywhere we can reach: the enclave holds it in `status.json` on a
    machine the scheduler deallocates minutes later.

    Stored as JSON text and treated as opaque. This service does not interpret
    the shape — that contract is between the enclave and the browser — so a new
    application adding fields needs no change here.
    """
    if result is None:
        return
    connect().execute(
        "UPDATE jobs SET result_json = ?, updated_at = ? WHERE job_id = ?",
        (json.dumps(result), now(), job_id),
    )


def get_result(job_id: str) -> Any | None:
    """The stored enclave payload for a job, or None.

    Returns None rather than raising on unparseable JSON: a corrupt row must not
    take down the status endpoint for every other job.
    """
    row = connect().execute(
        "SELECT result_json FROM jobs WHERE job_id = ?", (job_id,)
    ).fetchone()
    if row is None or not row["result_json"]:
        return None
    try:
        return json.loads(row["result_json"])
    except ValueError:
        logging.warning("job %s has unparseable result_json", job_id)
        return None


def latest_result_for_owner(owner_sub: str) -> Any | None:
    """The most recent stored result belonging to this caller.

    Backs `/enclave/status` for clients that ask "how did my run go" without
    naming a job. Scoped to the owner so it can never answer with somebody
    else's run — which is exactly what the singleton endpoint used to do.
    """
    row = connect().execute(
        """SELECT result_json FROM jobs
           WHERE owner_sub = ? AND result_json IS NOT NULL
           ORDER BY created_at DESC LIMIT 1""",
        (owner_sub,),
    ).fetchone()
    if row is None or not row["result_json"]:
        return None
    try:
        return json.loads(row["result_json"])
    except ValueError:
        return None


def drop_wrapped_keys(job_id: str) -> None:
    """Called on terminal states.

    The wrapped key is no longer inert to us — this middleware holds the private
    half — so clearing it once the job is done genuinely reduces what a stolen
    database plus a compromised TPM would yield. Under the old design this was
    tidiness; now it is hygiene.
    """
    connect().execute(
        """UPDATE jobs SET wrapped_key = NULL, output_wrapped_key = NULL,
                           updated_at = ?
           WHERE job_id = ?""",
        (now(), job_id),
    )


# ── TEE registry ──────────────────────────────────────────────────────────────

def upsert_tee(tee_id: str, base_url: str, azure_vm_id: str | None = None) -> None:
    connect().execute(
        """INSERT INTO tees (tee_id, base_url, azure_vm_id, idle_since)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(tee_id) DO UPDATE SET
               base_url = excluded.base_url,
               azure_vm_id = COALESCE(excluded.azure_vm_id, tees.azure_vm_id)""",
        (tee_id, base_url, azure_vm_id, now()),
    )


def update_tee(tee_id: str, **fields: Any) -> None:
    if not fields:
        return
    assignments = ", ".join(f"{k} = ?" for k in fields)
    connect().execute(
        f"UPDATE tees SET {assignments} WHERE tee_id = ?", (*fields.values(), tee_id)
    )


def get_tee(tee_id: str) -> dict[str, Any] | None:
    return _row_to_dict(
        connect().execute("SELECT * FROM tees WHERE tee_id = ?", (tee_id,)).fetchone()
    )


def list_tees() -> list[dict[str, Any]]:
    rows = connect().execute("SELECT * FROM tees ORDER BY tee_id").fetchall()
    return [dict(r) for r in rows]


def claim_tee_for_job(job_id: str) -> tuple[str, str] | None:
    """Atomically reserve one idle, healthy TEE for a QUEUED job.

    BEGIN IMMEDIATE takes the write lock before the SELECT, so the read that
    picks a TEE and the write that reserves it cannot interleave with another
    claim. Doing this optimistically instead would let two jobs select the same
    idle TEE and both believe they own it.

    One path now. This used to branch on whether the browser had wrapped a key
    for a *particular* TEE, joining on that TEE's key fingerprint so a rotation
    could not strand a job — and parking in ASSIGNED to beg the browser for a
    key when no wrapped-for TEE was free. None of that survives: the key is
    wrapped for the middleware, so **any** healthy TEE can run **any** job.

    Note what is deliberately no longer required: `public_key_pem` and a live
    `jwt_exp`. The registry's cached attestation is no longer what authorises a
    dispatch — the enclave is attested fresh, over the TLS channel it will
    receive the key on, at dispatch time. Requiring a cached token here would
    reject a perfectly good enclave for holding a stale copy of a token that is
    about to be replaced anyway.

    Returns (tee_id, new_state), or None if nothing suitable is free — the
    common case, and not an error.
    """
    conn = connect()
    conn.execute("BEGIN IMMEDIATE")
    try:
        job = conn.execute(
            "SELECT state, wrapped_key FROM jobs WHERE job_id = ?", (job_id,)
        ).fetchone()
        if job is None or job["state"] != model.QUEUED:
            conn.execute("ROLLBACK")
            return None
        if job["wrapped_key"] is None:
            # Nothing to dispatch with. Leave it queued rather than tying up a
            # machine: without a key the job cannot run on any TEE, so holding
            # one would starve jobs that can.
            conn.execute("ROLLBACK")
            return None

        busy = ",".join("?" for _ in model.HOLDS_TEE)
        row = conn.execute(
            f"""SELECT t.tee_id FROM tees t
                WHERE t.enabled = 1
                  AND t.power_state = 'running'
                  AND t.health = 'ok'
                  AND NOT EXISTS (
                      SELECT 1 FROM jobs j
                      WHERE j.tee_id = t.tee_id AND j.state IN ({busy}))
                ORDER BY t.idle_since LIMIT 1""",
            tuple(sorted(model.HOLDS_TEE)),
        ).fetchone()

        if row is None:
            conn.execute("ROLLBACK")
            return None

        tee_id = row["tee_id"]
        ts = now()
        conn.execute(
            """UPDATE jobs SET state = ?, tee_id = ?, assigned_at = ?, updated_at = ?
               WHERE job_id = ?""",
            (model.KEYED, tee_id, ts, ts, job_id),
        )
        conn.execute("UPDATE tees SET current_job_id = ? WHERE tee_id = ?", (job_id, tee_id))
        conn.execute(
            "INSERT INTO job_events (job_id, ts, state, detail) VALUES (?, ?, ?, ?)",
            (job_id, ts, model.KEYED, f"assigned to {tee_id}"),
        )
        conn.execute("COMMIT")
        return tee_id, model.KEYED
    except Exception:
        conn.execute("ROLLBACK")
        raise


def release_tee(tee_id: str) -> None:
    connect().execute(
        "UPDATE tees SET current_job_id = NULL, idle_since = ? WHERE tee_id = ?",
        (now(), tee_id),
    )


def busy_tee_ids() -> set[str]:
    """TEEs pinned by a job that still needs them.

    Derived from the jobs table rather than from `tees.current_job_id`, because
    that is how `claim_tee_for_job` decides availability and the two must not
    disagree. A stale `current_job_id` — left by a crash between a job ending
    and the pointer being cleared — would otherwise make a free machine look
    occupied forever, and the fleet would size itself around work that no longer
    exists.
    """
    placeholders = ",".join("?" for _ in model.HOLDS_TEE)
    rows = connect().execute(
        f"""SELECT DISTINCT tee_id FROM jobs
            WHERE tee_id IS NOT NULL AND state IN ({placeholders})""",
        tuple(sorted(model.HOLDS_TEE)),
    ).fetchall()
    return {r["tee_id"] for r in rows}


def idle_tees(idle_for_seconds: int) -> list[dict[str, Any]]:
    """Running TEEs holding no job and idle longer than the threshold — the
    deallocation candidates, longest-idle first.

    The ordering is what decides which machine survives when the fleet is
    trimmed. Longest-idle first means the survivor is the most recently used
    one, whose docker layers and page cache are still warm, so the TEE we keep
    as the spare is also the fastest one to start a job on.
    """
    placeholders = ",".join("?" for _ in model.HOLDS_TEE)
    rows = connect().execute(
        f"""SELECT * FROM tees t
            WHERE t.power_state = 'running'
              AND t.idle_since IS NOT NULL
              AND t.idle_since < ?
              AND NOT EXISTS (
                  SELECT 1 FROM jobs j
                  WHERE j.tee_id = t.tee_id AND j.state IN ({placeholders}))
            ORDER BY t.idle_since""",
        (now() - idle_for_seconds, *sorted(model.HOLDS_TEE)),
    ).fetchall()
    return [dict(r) for r in rows]


#: Power states the control plane can be asked to start out of.
#:
#: 'stopped' and 'unknown' are here deliberately. Both used to be dead ends:
#: claiming a TEE requires 'running' and starting one required 'deallocated', so
#: a TEE in either state was neither usable nor recoverable — a machine-shaped
#: hole in the fleet that only an operator could close. 'unknown' is the schema
#: default *and* what `azure_compute.power_state` returns when ARM does not
#: answer, so the hole opened on a freshly seeded fleet and again on any
#: control-plane blip. Starting a VM that is in fact already running is a no-op
#: at ARM, which is what makes the optimistic reading safe: the worst case is one
#: wasted call, against a failure mode that silently shrinks the fleet.
STARTABLE_POWER_STATES = ("deallocated", "stopped", "unknown")


def startable_tees() -> list[dict[str, Any]]:
    placeholders = ",".join("?" for _ in STARTABLE_POWER_STATES)
    rows = connect().execute(
        f"""SELECT * FROM tees
            WHERE enabled = 1 AND power_state IN ({placeholders})
            ORDER BY tee_id""",
        STARTABLE_POWER_STATES,
    ).fetchall()
    return [dict(r) for r in rows]


def counts_by_state() -> dict[str, int]:
    rows = connect().execute("SELECT state, COUNT(*) AS n FROM jobs GROUP BY state").fetchall()
    return {r["state"]: r["n"] for r in rows}


def count_active_needs_ner() -> int:
    """Jobs that need the NER TEE and are not finished (2026-11-22). Any
    non-terminal state counts, from CREATED on, so the NER TEE boots while the
    dataset is still uploading."""
    terminal = tuple(model.TERMINAL)
    marks = ", ".join("?" for _ in terminal)
    row = connect().execute(
        f"SELECT COUNT(*) AS n FROM jobs WHERE needs_ner = 1 AND state NOT IN ({marks})", terminal
    ).fetchone()
    return int(row["n"] if row else 0)
