"""Runs queued jobs on this machine, one at a time.

Takes the place of the fleet scheduler. For each job: unwrap the browser's keys,
decrypt the uploaded chunks to a private work folder, run SKALD there, encrypt
the result under the browser's output key, then delete the work folder. That
folder holds the raw rows and SKALD's key material (salts, vaults), so it is
removed whatever happens, and any left by a crash are removed at start-up. The
fleet does the same by keeping those in memory only.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import shutil
import subprocess
import threading
import time

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

import hierarchies
import output_renames
from enclave_direct_upload import decrypt_chunk, write_output_container
from jobs import model, spool, store

DATA_ROOT = os.getenv("DATA_ROOT", "/var/lib/anamika")
WORK_ROOT = os.path.join(DATA_ROOT, "work")
OUTPUT_ROOT = os.path.join(DATA_ROOT, "outputs")
SKALD_BIN = os.getenv("SKALD_BIN", "/usr/local/bin/skald_pipeline")
MAX_RUNTIME_S = int(os.getenv("JOB_MAX_RUNTIME_SECONDS", str(6 * 3600)))
OUTPUT_TTL_S = int(float(os.getenv("OUTPUT_TTL_HOURS", "72")) * 3600)
UPLOAD_TTL_S = int(os.getenv("UPLOAD_TTL_SECONDS", "3600"))
EXTENSION = {"csv": ".csv", "json": ".json", "excel": ".xlsx"}
CONTENT_TYPE = {".csv": "text/csv", ".json": "application/json",
                ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
# Nested JSON and FHIR runs: SKALD writes one document per input file into a subfolder
# and names no result file (the fleet's P3DX_SDK.nested_json_outputs reads the same modes).
DOCUMENT_MODES = {"nested_json_deidentification", "fhir_bundle_deidentification"}
log = logging.getLogger("runner")


class JobError(Exception):
    """A failure whose text is safe and useful to show the person who started the run."""


class Cancelled(Exception):
    pass


# ── This server's key ─────────────────────────────────────────────────────────

def load_or_create_key() -> rsa.RSAPrivateKey:
    path = os.path.join(DATA_ROOT, "server_key.pem")
    if os.path.exists(path):
        with open(path, "rb") as f:
            return serialization.load_pem_private_key(f.read(), password=None)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                  serialization.NoEncryption()))
    return key


def public_identity(key: rsa.RSAPrivateKey) -> dict:
    pub = key.public_key()
    der = pub.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    pem = pub.public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    return {"public_key": pem.decode(), "fingerprint": hashlib.sha256(der).hexdigest()}


def open_config(data_key: bytes, token) -> bytes:
    """Decrypt what the website's encryptWithFernet() made.

    It differs from standard Fernet twice: the key's first half encrypts and its
    second half signs (the standard has them the other way round), and the trailing
    "=" signs are missing. The fleet's Bundle/decryption.py reads the same format.
    """
    token = token.encode() if isinstance(token, str) else bytes(token)
    token += b"=" * (-len(token) % 4)
    return Fernet(base64.urlsafe_b64encode(data_key[16:] + data_key[:16])).decrypt(token)


def output_path_for(job_id: str) -> str:
    return os.path.join(OUTPUT_ROOT, f"{job_id}.enc")


# ── One job ───────────────────────────────────────────────────────────────────

def check_config(config: dict) -> None:
    """Refuse what this setup cannot or must not do, before touching the data."""
    section = config.get(config.get("data_type") or "")
    if not isinstance(section, dict):
        raise JobError("The configuration has no settings for its data type.")
    if section.get("input") or section.get("output_sink"):
        raise JobError("Reading from or writing to a database is not allowed on this server.")
    if (section.get("free_text_anonymization") or {}).get("enabled"):
        raise JobError("Name detection in free-text columns is not part of this setup. "
                       "Remove or suppress the free-text columns and run again.")


class Runner:
    def __init__(self, key: rsa.RSAPrivateKey, tick: float = 1.0):
        self._key, self._tick = key, tick

    # register_job_routes() calls this from the fleet's callback route, which
    # nothing here uses (no TEE_CALLBACK_SECRET is set, so it always answers 401).
    def complete(self, *_args) -> None:
        raise RuntimeError("not used in the single-server setup")

    def start(self) -> None:
        for d in (WORK_ROOT, OUTPUT_ROOT):
            os.makedirs(d, mode=0o700, exist_ok=True)
        for name in os.listdir(WORK_ROOT):
            shutil.rmtree(os.path.join(WORK_ROOT, name), ignore_errors=True)
        for state in (model.KEYED, model.DISPATCHING, model.RUNNING):
            for job in store.jobs_in_state(state):
                self._finish(job["job_id"], model.FAILED, error="The server restarted during this run. Please start it again.")
        threading.Thread(target=self._loop, name="runner", daemon=True).start()

    def _loop(self) -> None:
        last_sweep = 0.0
        while True:
            try:
                if time.time() - last_sweep > 300:
                    last_sweep = time.time()
                    self.sweep()
                job = next((j for j in store.jobs_in_state(model.QUEUED)
                            if store.get_wrapped_key(j["job_id"])), None)
                if job:
                    self.run_job(job["job_id"])
                    continue
            except Exception:
                log.exception("runner loop")
            time.sleep(self._tick)

    def sweep(self) -> None:
        for state in (model.CREATED, model.UPLOADING):
            for job in store.jobs_stalled_in(state, UPLOAD_TTL_S):
                self._finish(job["job_id"], model.FAILED, error="The upload was not finished.")
        for name in os.listdir(OUTPUT_ROOT):
            path = os.path.join(OUTPUT_ROOT, name)
            if time.time() - os.path.getmtime(path) > OUTPUT_TTL_S:
                os.unlink(path)

    def _finish(self, job_id: str, state: str, **fields) -> None:
        try:
            store.set_state(job_id, state, detail=fields.get("error"), finished_at=store.now(), **fields)
        except model.IllegalTransition:
            log.info("job %s already ended", job_id)
        store.drop_wrapped_keys(job_id)
        spool.destroy(job_id)

    def run_job(self, job_id: str) -> None:
        work = os.path.join(WORK_ROOT, job_id)
        started = time.time()
        try:
            store.set_state(job_id, model.KEYED, detail="starting")
            store.set_state(job_id, model.DISPATCHING, detail="decrypting the upload")
            result = self._process(job_id, work)
            url = result.pop("_url")
            store.put_result(job_id, result)     # first: whoever sees COMPLETED must find the result
            self._finish(job_id, model.COMPLETED, output_url=url)
            log.info("job %s completed in %.0f s", job_id, time.time() - started)
        except (Cancelled, model.IllegalTransition):
            log.info("job %s cancelled", job_id)
            self._drop_output(job_id)
        except JobError as e:
            self._drop_output(job_id)
            self._finish(job_id, model.FAILED, error=str(e))
        except Exception:
            log.exception("job %s", job_id)
            self._drop_output(job_id)
            self._finish(job_id, model.FAILED, error="The run failed on the server. The server log has the details.")
        finally:
            shutil.rmtree(work, ignore_errors=True)

    @staticmethod
    def _drop_output(job_id: str) -> None:
        try:
            os.unlink(output_path_for(job_id))
        except FileNotFoundError:
            pass

    def _unwrap(self, blob: bytes) -> bytes:
        raw = self._key.decrypt(blob, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
        if len(raw) != 32:
            raise ValueError("unexpected key length")
        return raw

    def _process(self, job_id: str, work: str) -> dict:
        job = store.get_job(job_id)
        wrapped = store.get_wrapped_key(job_id)
        try:
            data_key, output_key = self._unwrap(wrapped["wrapped_key"]), self._unwrap(wrapped["output_wrapped_key"])
            config = json.loads(open_config(data_key, job["config_ciphertext"]))
        except (ValueError, TypeError, InvalidToken) as e:
            raise JobError("The run's keys could not be opened. Reload the page and start again.") from e
        check_config(config)

        for d in ("config", "data", "output", "keys", "chunks"):
            os.makedirs(os.path.join(work, d), mode=0o700)
        data_path = os.path.join(work, "data", "data" + EXTENSION[job["format"]])
        self._decrypt_upload(job, data_key, data_path)
        spool.destroy(job_id)
        if job["format"] == "csv":
            try:
                added = hierarchies.complete(config, data_path)
            except KeyError as e:
                raise JobError(f"The settings name columns this table does not have: {e.args[0]}.") from e
            except ValueError as e:
                raise JobError(str(e)) from e
            if added:
                log.info("job %s: added steps for %s", job_id, added)      # counts only, never values
        elif config.pop("hierarchy_rules", None):
            raise JobError("These settings work with CSV files only. Save the table as CSV and run again.")
        with open(os.path.join(work, "config", "config.json"), "w", encoding="utf-8") as f:
            json.dump(config, f)

        store.set_state(job_id, model.RUNNING, detail="anonymising", started_at=store.now())
        self._run_skald(job_id, work)
        return self._collect(job, work, output_key)

    def _decrypt_upload(self, job: dict, key: bytes, dest: str) -> None:
        job_id, total, iv = job["job_id"], job["chunk_count"], base64.b64decode(job["base_iv"])
        digests = store.chunk_digests(job_id)
        with open(dest, "wb") as out:
            for i in range(total):
                with spool.open_chunk(job_id, i) as f:
                    plain = decrypt_chunk(key, iv, job_id, i, total, f.read())
                if hashlib.sha256(plain).hexdigest() != digests[i]:
                    raise JobError(f"Part {i + 1} of the upload arrived damaged. Please run it again.")
                out.write(plain)

    def _run_skald(self, job_id: str, work: str) -> None:
        with open(os.path.join(work, "console.log"), "wb") as console:
            proc = subprocess.Popen([SKALD_BIN], cwd=work, stdout=console, stderr=subprocess.STDOUT,
                                    env={"PATH": "/usr/bin:/bin"})
            deadline = time.time() + MAX_RUNTIME_S
            while proc.poll() is None:
                state = store.get_job(job_id)["state"]
                if state != model.RUNNING or time.time() > deadline:
                    proc.kill()
                    proc.wait()
                    if state != model.RUNNING:
                        raise Cancelled()
                    raise JobError(f"The run was stopped after {MAX_RUNTIME_S // 60} minutes.")
                try:
                    proc.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    pass
        if proc.returncode == 0:
            return
        if proc.returncode in (-9, 137):
            raise JobError("The server ran out of memory during this run.")
        raise JobError(self._skald_error(work) or f"Anonymisation failed (code {proc.returncode}).")

    @staticmethod
    def _skald_error(work: str) -> str | None:
        try:
            with open(os.path.join(work, "output", "status.json"), encoding="utf-8") as f:
                err = json.load(f).get("error") or {}
        except (OSError, ValueError):
            return None
        if not isinstance(err, dict):
            return str(err)[:600]
        parts = [str(err.get(k)) for k in ("message", "details", "suggested_fix") if err.get(k)]
        return " ".join(parts)[:900] or None

    @staticmethod
    def _document(out_dir: str, reported: str) -> str | None:
        """The one JSON document of a nested or FHIR run. Never the top of the output
        folder: a run's key material can be there."""
        folder = os.path.join(out_dir, os.path.basename(os.path.normpath(reported)))
        if not os.path.isdir(folder) or os.path.islink(folder) or os.path.realpath(folder) == os.path.realpath(out_dir):
            return None
        found = [p for n in os.listdir(folder) if n.lower().endswith(".json")
                 and os.path.isfile(p := os.path.join(folder, n)) and not os.path.islink(p)]
        return found[0] if len(found) == 1 else None

    def _collect(self, job: dict, work: str, output_key: bytes) -> dict:
        out_dir = os.path.join(work, "output")
        status_path = os.path.join(out_dir, "status.json")
        with open(status_path, encoding="utf-8") as f:
            status = json.load(f)
        outputs = status.get("outputs") if isinstance(status.get("outputs"), dict) else {}
        result = {"status": "success", "application": "direct-upload", "phase": status.get("phase"),
                  # Statistics only: no sample rows and no paths of this machine.
                  "outputs": {k: v for k, v in outputs.items()
                              if k not in ("sample_generalized_rows", "source_config", "output_directory", "key_census")
                              and not k.endswith("_path")},
                  "_url": None}
        renamed = output_renames.apply_output_renames(out_dir, os.path.join(work, "config"), status_path)
        if renamed:
            log.info("job %s renamed %d column(s)", job["job_id"], sum(len(v) for v in renamed["files"].values()))

        path = next((p for k in ("restored_workbook_path", "format_matched_output_path", "final_output_path")
                     if outputs.get(k) and os.path.isfile(p := os.path.join(out_dir, os.path.basename(outputs[k])))), None)
        if outputs.get("mode") in DOCUMENT_MODES:
            path = self._document(out_dir, str(outputs.get("output_directory") or ""))
        if path is None:
            if status.get("phase") == "awaiting_pass2":     # pass 1 answers with a parameter grid, not a file
                return result
            raise JobError("The run finished but wrote no result file.")
        ext = os.path.splitext(path)[1].lower()
        stem = os.path.splitext(os.path.basename(job["filename"] or "dataset"))[0]
        name = f"{stem}_anonymised{ext}"
        tmp = output_path_for(job["job_id"]) + ".tmp"
        with open(tmp, "wb") as f:
            # A fresh IV: this key encrypts exactly one container.
            header = write_output_container(path, f, run_id=job["job_id"], output_key=output_key,
                                            output_base_iv=os.urandom(12), filename=name,
                                            content_type=CONTENT_TYPE.get(ext, "application/octet-stream"))
        os.replace(tmp, output_path_for(job["job_id"]))
        url = f"local://outputs/{job['job_id']}.enc"
        result["outputs"]["direct"] = {
            "outputBlobUrl": url, "filename": name, "bytes": header["total_bytes"],
            "expires_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + OUTPUT_TTL_S))}
        result["_url"] = url
        return result
