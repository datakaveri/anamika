-- Job store for p3dx-buffer-middleware.
--
-- Nothing in here is secret. `config_ciphertext` / `urls_ciphertext` are Fernet
-- tokens and `wrapped_key` is RSA-OAEP output; this service holds no key that
-- can open any of them. Keep it that way — if a column ever needs a plaintext
-- data key, the design has gone wrong.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS jobs (
    job_id            TEXT PRIMARY KEY,
    owner_sub         TEXT NOT NULL,
    application       TEXT NOT NULL,
    ingest_mode       TEXT NOT NULL CHECK (ingest_mode IN ('blob', 'upload')),
    state             TEXT NOT NULL,
    tee_id            TEXT REFERENCES tees(tee_id),

    -- Opaque payload carried from the browser to the enclave.
    config_ciphertext BLOB,
    urls_ciphertext   BLOB,

    -- Upload-mode only.
    spool_path        TEXT,
    filename          TEXT,
    format            TEXT,
    total_bytes       INTEGER,
    chunk_size        INTEGER,
    chunk_count       INTEGER,
    chunk_digest_root TEXT,
    -- AES-GCM base IVs, base64. Not secret (an IV is public by construction) and
    -- known at submit time, unlike the wrapped keys which wait for assignment.
    base_iv           TEXT,
    output_base_iv    TEXT,

    output_url        TEXT,
    error             TEXT,
    attempts          INTEGER NOT NULL DEFAULT 0,

    created_at        INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL,
    assigned_at       INTEGER,
    started_at        INTEGER,
    finished_at       INTEGER,
    -- Deadline for the browser to supply a wrapped key once ASSIGNED. Past this,
    -- the scheduler expires the job and releases the TEE rather than holding a
    -- machine idle for a tab that was closed.
    key_deadline      INTEGER
);

-- One row per (job, TEE) the data key has been wrapped for.
--
-- Deliberately a map rather than a column on `jobs`. Today the browser wraps at
-- assignment, so exactly one row appears per job. Wrapping for the whole fleet
-- at submit time instead — which would let the user close their tab during the
-- queue wait — becomes a scheduler change with no migration. See plan Risk R1.
CREATE TABLE IF NOT EXISTS job_wrapped_keys (
    job_id          TEXT NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    tee_id          TEXT NOT NULL,
    -- Dataset key and output key, each RSA-OAEP-wrapped under this TEE's public
    -- key. The enclave's upload init requires both up front, so they travel
    -- together and are stored together.
    wrapped_key     BLOB NOT NULL,
    output_wrapped_key BLOB,
    -- Fingerprint of the public key this was wrapped under. A TEE that has
    -- rotated its keypair since cannot decrypt it, so dispatch must compare.
    key_fingerprint TEXT NOT NULL,
    created_at      INTEGER NOT NULL,
    PRIMARY KEY (job_id, tee_id)
);

-- One row per ciphertext chunk landed in the spool.
--
-- The per-chunk SHA-256 is what lets us recompute the digest root the enclave
-- will verify (SHA-256 over the concatenated raw digests, in index order — see
-- chunk_digest_root() in the enclave's enclave_direct_upload.py). Keeping the
-- digests here rather than in sidecar files means /status and resume-after-
-- reload are plain queries.
-- Two digests per chunk, because two different parties need to check different
-- things and neither can do the other's job:
--
--   sha256           of the CIPHERTEXT. What we can verify ourselves, since it
--                    is the only form of the chunk we ever hold.
--   plaintext_sha256 of the PLAINTEXT. Opaque to us — we have no key — but it
--                    is what the enclave checks after decrypting, and what the
--                    digest root is built from. We relay it untouched.
--
-- Using the ciphertext digest for the root would make the enclave reject every
-- chunk, since it hashes what it decrypted.
CREATE TABLE IF NOT EXISTS job_chunks (
    job_id           TEXT NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    idx              INTEGER NOT NULL,
    sha256           TEXT NOT NULL,
    plaintext_sha256 TEXT,
    bytes            INTEGER NOT NULL,
    received_at      INTEGER NOT NULL,
    PRIMARY KEY (job_id, idx)
);

CREATE TABLE IF NOT EXISTS tees (
    tee_id          TEXT PRIMARY KEY,
    azure_vm_id     TEXT,
    base_url        TEXT NOT NULL,
    public_key_pem  TEXT,
    key_fingerprint TEXT,
    maa_jwt         TEXT,
    jwt_exp         INTEGER,
    -- Azure control-plane view: running | deallocated | starting | deallocating | unknown
    power_state     TEXT NOT NULL DEFAULT 'unknown',
    -- Our view of the enclave manager: ok | unreachable | unattested
    health          TEXT NOT NULL DEFAULT 'unknown',
    current_job_id  TEXT,
    enabled         INTEGER NOT NULL DEFAULT 1,
    last_seen       INTEGER,
    idle_since      INTEGER
);

-- Append-only audit trail. Every state change writes one row; this is the first
-- thing to read when a job misbehaves.
CREATE TABLE IF NOT EXISTS job_events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id  TEXT NOT NULL,
    ts      INTEGER NOT NULL,
    state   TEXT NOT NULL,
    detail  TEXT
);

-- Queue scan: QUEUED jobs in FIFO order.
CREATE INDEX IF NOT EXISTS idx_jobs_queue   ON jobs(state, created_at);
-- Owner's run history.
CREATE INDEX IF NOT EXISTS idx_jobs_owner   ON jobs(owner_sub, created_at DESC);
-- Timeout sweeps.
CREATE INDEX IF NOT EXISTS idx_jobs_updated ON jobs(state, updated_at);
CREATE INDEX IF NOT EXISTS idx_events_job   ON job_events(job_id, ts);
