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
    """Apply the schema. Idempotent — every statement is CREATE ... IF NOT EXISTS."""
    with open(_schema_path()) as f:
        connect().executescript(f.read())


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
                  error, created_at, finished_at
           FROM jobs WHERE owner_sub = ? ORDER BY created_at DESC LIMIT ?""",
        (owner_sub, limit),
    ).fetchall()
    return [dict(r) for r in rows]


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
    """Update columns without a state change (upload progress, digest root...)."""
    if not fields:
        return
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

def record_chunk(job_id: str, index: int, sha256: str, nbytes: int) -> None:
    """Note a verified chunk. Idempotent so a client retry after a dropped
    response overwrites rather than duplicating."""
    connect().execute(
        """INSERT INTO job_chunks (job_id, idx, sha256, bytes, received_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(job_id, idx) DO UPDATE SET
               sha256 = excluded.sha256, bytes = excluded.bytes,
               received_at = excluded.received_at""",
        (job_id, index, sha256, nbytes, now()),
    )


def received_chunks(job_id: str) -> list[int]:
    rows = connect().execute(
        "SELECT idx FROM job_chunks WHERE job_id = ? ORDER BY idx", (job_id,)
    ).fetchall()
    return [r["idx"] for r in rows]


def chunk_digests(job_id: str) -> list[str]:
    """Per-chunk SHA-256s in index order — the input to the digest root."""
    rows = connect().execute(
        "SELECT sha256 FROM job_chunks WHERE job_id = ? ORDER BY idx", (job_id,)
    ).fetchall()
    return [r["sha256"] for r in rows]


def spooled_bytes(job_id: str) -> int:
    row = connect().execute(
        "SELECT COALESCE(SUM(bytes), 0) AS n FROM job_chunks WHERE job_id = ?", (job_id,)
    ).fetchone()
    return row["n"]


# ── Wrapped keys ──────────────────────────────────────────────────────────────

def put_wrapped_key(
    job_id: str,
    tee_id: str,
    wrapped_key: bytes,
    output_wrapped_key: bytes | None,
    key_fingerprint: str,
) -> None:
    """Store the data and output keys as wrapped by the browser under a TEE's
    public key.

    Both are RSA-OAEP ciphertext. We hold no private key and cannot open either;
    they are stored only to hand to the enclave at dispatch.
    """
    connect().execute(
        """INSERT INTO job_wrapped_keys
               (job_id, tee_id, wrapped_key, output_wrapped_key, key_fingerprint, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(job_id, tee_id) DO UPDATE SET
               wrapped_key = excluded.wrapped_key,
               output_wrapped_key = excluded.output_wrapped_key,
               key_fingerprint = excluded.key_fingerprint,
               created_at = excluded.created_at""",
        (job_id, tee_id, wrapped_key, output_wrapped_key, key_fingerprint, now()),
    )


def get_wrapped_key(job_id: str, tee_id: str) -> dict[str, Any] | None:
    return _row_to_dict(
        connect().execute(
            """SELECT wrapped_key, output_wrapped_key, key_fingerprint
               FROM job_wrapped_keys WHERE job_id = ? AND tee_id = ?""",
            (job_id, tee_id),
        ).fetchone()
    )


def wrapped_key_tees(job_id: str) -> set[str]:
    """TEEs this job already has a wrapped key for — the set the scheduler may
    dispatch to without asking the browser again."""
    rows = connect().execute(
        "SELECT tee_id FROM job_wrapped_keys WHERE job_id = ?", (job_id,)
    ).fetchall()
    return {r["tee_id"] for r in rows}


def drop_wrapped_keys(job_id: str) -> None:
    """Called on terminal states. The wrapped key is useless without the TEE's
    private key, but there is no reason to keep it once the job is done."""
    connect().execute("DELETE FROM job_wrapped_keys WHERE job_id = ?", (job_id,))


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


def claim_tee_for_job(job_id: str, key_ttl_seconds: int) -> str | None:
    """Atomically reserve one idle, healthy, attested TEE for a QUEUED job.

    BEGIN IMMEDIATE takes the write lock before the SELECT, so the read that
    picks a TEE and the write that reserves it cannot interleave with another
    claim. Doing this optimistically instead would let two jobs select the same
    idle TEE and both believe they own it.

    Returns the tee_id, or None if nothing suitable is free (the common case —
    callers should treat it as "try again next tick", not an error).
    """
    conn = connect()
    conn.execute("BEGIN IMMEDIATE")
    try:
        job = conn.execute("SELECT state FROM jobs WHERE job_id = ?", (job_id,)).fetchone()
        if job is None or job["state"] != model.QUEUED:
            conn.execute("ROLLBACK")
            return None

        placeholders = ",".join("?" for _ in model.HOLDS_TEE)
        row = conn.execute(
            f"""SELECT t.tee_id FROM tees t
                WHERE t.enabled = 1
                  AND t.power_state = 'running'
                  AND t.health = 'ok'
                  AND t.public_key_pem IS NOT NULL
                  AND t.jwt_exp > ?
                  AND NOT EXISTS (
                      SELECT 1 FROM jobs j
                      WHERE j.tee_id = t.tee_id AND j.state IN ({placeholders}))
                ORDER BY t.idle_since
                LIMIT 1""",
            (now(), *sorted(model.HOLDS_TEE)),
        ).fetchone()
        if row is None:
            conn.execute("ROLLBACK")
            return None

        tee_id = row["tee_id"]
        ts = now()
        conn.execute(
            """UPDATE jobs SET state = ?, tee_id = ?, assigned_at = ?, updated_at = ?,
                               key_deadline = ?
               WHERE job_id = ?""",
            (model.ASSIGNED, tee_id, ts, ts, ts + key_ttl_seconds, job_id),
        )
        conn.execute("UPDATE tees SET current_job_id = ? WHERE tee_id = ?", (job_id, tee_id))
        conn.execute(
            "INSERT INTO job_events (job_id, ts, state, detail) VALUES (?, ?, ?, ?)",
            (job_id, ts, model.ASSIGNED, f"assigned to {tee_id}"),
        )
        conn.execute("COMMIT")
        return tee_id
    except Exception:
        conn.execute("ROLLBACK")
        raise


def release_tee(tee_id: str) -> None:
    connect().execute(
        "UPDATE tees SET current_job_id = NULL, idle_since = ? WHERE tee_id = ?",
        (now(), tee_id),
    )


def idle_tees(idle_for_seconds: int) -> list[dict[str, Any]]:
    """Running TEEs holding no job and idle longer than the threshold — the
    deallocation candidates."""
    placeholders = ",".join("?" for _ in model.HOLDS_TEE)
    rows = connect().execute(
        f"""SELECT * FROM tees t
            WHERE t.power_state = 'running'
              AND t.idle_since IS NOT NULL
              AND t.idle_since < ?
              AND NOT EXISTS (
                  SELECT 1 FROM jobs j
                  WHERE j.tee_id = t.tee_id AND j.state IN ({placeholders}))""",
        (now() - idle_for_seconds, *sorted(model.HOLDS_TEE)),
    ).fetchall()
    return [dict(r) for r in rows]


def startable_tees() -> list[dict[str, Any]]:
    rows = connect().execute(
        "SELECT * FROM tees WHERE enabled = 1 AND power_state = 'deallocated' ORDER BY tee_id"
    ).fetchall()
    return [dict(r) for r in rows]


def counts_by_state() -> dict[str, int]:
    rows = connect().execute("SELECT state, COUNT(*) AS n FROM jobs GROUP BY state").fetchall()
    return {r["state"]: r["n"] for r in rows}
