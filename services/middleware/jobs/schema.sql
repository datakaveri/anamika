-- Job store for p3dx-buffer-middleware.
--
-- Nothing in here is plaintext. `config_ciphertext` / `urls_ciphertext` are
-- Fernet tokens and `wrapped_key` is RSA-OAEP output. If a column ever needs a
-- plaintext data key, the design has gone wrong: keys are unwrapped in memory
-- at dispatch and zeroised immediately after.
--
-- What HAS changed, and it is worth being blunt about: the wrapped keys here are
-- now wrapped for *this middleware*, which runs in a TEE and holds the private
-- half. Previously they were wrapped for a processing enclave and this service
-- provably could not open them. It can now. That property was traded for one
-- where the middleware is trusted because it is attested — see enclave/ and
-- routes/attestation.py. A stolen copy of this database is still useless without
-- the middleware's vTPM.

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
    -- AES-GCM base IVs, base64. Not secret (an IV is public by construction).
    base_iv           TEXT,
    output_base_iv    TEXT,

    -- Dataset key and output key, RSA-OAEP-SHA256 wrapped under the MIDDLEWARE's
    -- attested public key. Columns on the job rather than a (job, TEE) map: the
    -- browser wraps once, for a party that exists before any enclave is chosen,
    -- so there is exactly one key per job and nothing to key by TEE. This is
    -- what lets the user close the tab the moment the upload finishes.
    wrapped_key       BLOB,
    output_wrapped_key BLOB,

    output_url        TEXT,
    -- The enclave's own status.json for this run, verbatim, captured from the
    -- completion callback. It is the ONLY copy that outlives the enclave: the
    -- original lives on a machine that is deallocated minutes after the job
    -- finishes, and it carries everything the result view needs that
    -- `output_url` does not — application, phase, outputs.dicom/image/direct,
    -- the k-anon parameter grid. Opaque to this service; stored and returned
    -- unchanged.
    result_json       TEXT,
    error             TEXT,
    attempts          INTEGER NOT NULL DEFAULT 0,

    created_at        INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL,
    assigned_at       INTEGER,
    started_at        INTEGER,
    finished_at       INTEGER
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

-- Issue reports from the UI's "Report an issue" dialog.
--
-- Stored rather than only mailed: mail delivery is best-effort and there is no
-- SMTP transport configured on this host today, so a mail-only path would
-- accept reports and lose them. `delivered` says which actually happened.
--
-- Holds no dataset content by design -- see the "Deliberately NOT collected"
-- note in the UI's reportContext.ts. It does hold the reporter's identity, so
-- it is not a table to copy anywhere with a wider audience.
CREATE TABLE IF NOT EXISTS feedback (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_sub TEXT    NOT NULL,
    created_at   INTEGER NOT NULL,
    subject      TEXT,
    category     TEXT,
    description  TEXT,
    report       TEXT,
    context_json TEXT,
    -- 'stored' until a transport confirms otherwise, then 'mail'.
    delivered    TEXT    NOT NULL DEFAULT 'stored'
);

CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC);
