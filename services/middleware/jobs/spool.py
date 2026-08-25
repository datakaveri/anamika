"""On-disk buffer for a queued job's ciphertext.

This module is why the service is called *buffer*-middleware. A job may sit in
the queue for minutes; parking its payload in the enclave's tmpfs for that whole
time would occupy the exact resource we are trying to schedule. So chunks land
here instead, and the assigned enclave receives them at dispatch.

What lands here is AES-256-GCM ciphertext under a key this service has never
seen and cannot obtain — the browser wraps it under an enclave's RSA public key,
and no private key exists outside the enclaves. Treat these bytes as opaque:
never decode, never sniff, never log a body.

Chunks are written streaming, straight from the request socket. A chunk is
verified against its client-declared SHA-256 and only then moved into place, so
a torn or truncated upload can never be mistaken for a complete one.
"""

from __future__ import annotations

import hashlib
import logging
import os
import shutil
import tempfile

SPOOL_ROOT = os.getenv("JOB_SPOOL_ROOT", "/var/lib/p3dx-buffer/jobs")

#: Refuse new uploads below this much free space. Running the spool disk to zero
#: takes the whole service down (SQLite lives on it too), so we stop early and
#: return 507 rather than failing in a way that needs an operator.
MIN_FREE_BYTES = int(os.getenv("JOB_SPOOL_MIN_FREE_BYTES", str(2 * 1024 * 1024 * 1024)))


class SpoolFull(RuntimeError):
    pass


class ChunkDigestMismatch(RuntimeError):
    pass


def job_dir(job_id: str) -> str:
    return os.path.join(SPOOL_ROOT, job_id)


def _chunk_path(job_id: str, index: int) -> str:
    return os.path.join(job_dir(job_id), f"chunk-{index:03d}.bin")


def ensure_root() -> None:
    os.makedirs(SPOOL_ROOT, mode=0o700, exist_ok=True)
    # makedirs honours the umask, so an existing directory keeps whatever mode
    # it was created with. Set it explicitly.
    os.chmod(SPOOL_ROOT, 0o700)


def free_bytes() -> int:
    ensure_root()
    st = os.statvfs(SPOOL_ROOT)
    return st.f_bavail * st.f_frsize


def check_capacity(needed: int) -> None:
    if free_bytes() - needed < MIN_FREE_BYTES:
        raise SpoolFull(
            f"insufficient spool space: need {needed} bytes with {MIN_FREE_BYTES} reserve"
        )


def create(job_id: str) -> str:
    path = job_dir(job_id)
    os.makedirs(path, mode=0o700, exist_ok=True)
    os.chmod(path, 0o700)
    return path


def write_chunk(job_id: str, index: int, stream, max_bytes: int, expected_sha256: str) -> tuple[int, str]:
    """Stream one chunk to disk, verify its digest, and commit it.

    `stream` is the raw request body (werkzeug's `request.stream`) — read in
    bounded slices and never materialised whole, so a 64 MiB chunk costs a 1 MiB
    buffer rather than 64 MiB of heap per concurrent upload.

    Written to a temp file in the same directory and renamed only after the
    digest matches. rename(2) within a directory is atomic, so a chunk file that
    exists is always a chunk that verified.

    Returns (bytes_written, sha256_hex). Raises ChunkDigestMismatch on tamper or
    truncation, ValueError if the chunk exceeds max_bytes.
    """
    directory = create(job_id)
    digest = hashlib.sha256()
    total = 0

    fd, tmp_path = tempfile.mkstemp(dir=directory, prefix=f".chunk-{index:03d}-")
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as fh:
            while True:
                buf = stream.read(1024 * 1024)
                if not buf:
                    break
                total += len(buf)
                if total > max_bytes:
                    raise ValueError(f"chunk exceeds {max_bytes} bytes")
                digest.update(buf)
                fh.write(buf)
            # The enclave will reject a corrupt payload much later and much more
            # expensively; fsync here so a middleware crash cannot resurrect a
            # half-written chunk as a verified one.
            fh.flush()
            os.fsync(fh.fileno())

        actual = digest.hexdigest()
        if actual != expected_sha256.lower():
            raise ChunkDigestMismatch(
                f"chunk {index} digest mismatch (declared {expected_sha256}, got {actual})"
            )

        os.replace(tmp_path, _chunk_path(job_id, index))
        tmp_path = None
        return total, actual
    finally:
        if tmp_path is not None:
            _quiet_unlink(tmp_path)


def open_chunk(job_id: str, index: int):
    """Open a committed chunk for streaming to the enclave. Caller closes."""
    return open(_chunk_path(job_id, index), "rb")


def chunk_size_on_disk(job_id: str, index: int) -> int:
    return os.path.getsize(_chunk_path(job_id, index))


def has_chunk(job_id: str, index: int) -> bool:
    return os.path.exists(_chunk_path(job_id, index))


def destroy(job_id: str) -> None:
    """Remove a job's spool once it can no longer be needed.

    Best-effort overwrite before unlink. On a copy-on-write or log-structured
    filesystem this does not guarantee the old blocks are gone, so it is a
    defence-in-depth measure, not a shredding guarantee — the real protection is
    that these bytes are ciphertext we hold no key for.
    """
    directory = job_dir(job_id)
    if not os.path.isdir(directory):
        return
    for name in os.listdir(directory):
        path = os.path.join(directory, name)
        if not os.path.isfile(path):
            continue
        try:
            size = os.path.getsize(path)
            with open(path, "r+b") as fh:
                fh.write(b"\0" * min(size, 1024 * 1024))
                fh.flush()
                os.fsync(fh.fileno())
        except OSError as e:
            logging.warning("spool: overwrite before unlink failed for %s: %s", path, e)
        _quiet_unlink(path)
    try:
        shutil.rmtree(directory)
    except OSError as e:
        logging.warning("spool: rmtree failed for %s: %s", directory, e)


def _quiet_unlink(path: str) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass


def orphan_dirs(known_job_ids: set[str]) -> list[str]:
    """Spool directories with no corresponding job row.

    These accumulate when the process dies between creating a directory and
    committing the job row. The sweeper reconciles disk against the database
    rather than trusting either alone.
    """
    ensure_root()
    return [d for d in os.listdir(SPOOL_ROOT)
            if os.path.isdir(os.path.join(SPOOL_ROOT, d)) and d not in known_job_ids]
