"""Job API — everything the browser talks to.

The shape of the flow, and why it is shaped that way:

    POST /jobs                      -> job_id                (browser keeps the data key)
    POST /jobs/<id>/upload/init     -> accept chunk plan
    PUT  /jobs/<id>/upload/chunk/N  -> ciphertext into the spool
    POST /jobs/<id>/upload/complete -> QUEUED
    GET  /jobs/<id>                 -> ... QUEUED (with queue position) ...
                                    -> ASSIGNED + {tee_id, public_key_pem, maa_jwt}
    POST /jobs/<id>/key             -> browser verified attestation, wrapped for that TEE
    GET  /jobs/<id>                 -> RUNNING -> COMPLETED + output_url

The browser must verify the MAA JWT and take the public key *from the verified
token*, not from `public_key_pem` in our response. We return the key only so the
client can check it matches what the token carries; trusting our copy would make
this service a key distributor, which is the one role it must never have.

Every route authorises against the job's `owner_sub`. Note the caveat in auth.py
about what that is currently worth.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import logging
import os

from flask import jsonify, request

import auth
from jobs import config, model, spool, store

_MB = 1024 * 1024

MAX_CHUNKS       = int(os.getenv("UPLOAD_MAX_CHUNKS", "16"))
MAX_CHUNK_BYTES  = int(os.getenv("UPLOAD_MAX_CHUNK_BYTES", str(64 * _MB + 64)))
MAX_TOTAL_BYTES  = {
    "csv":   int(os.getenv("UPLOAD_MAX_BYTES_CSV",   str(100 * _MB))),
    "json":  int(os.getenv("UPLOAD_MAX_BYTES_JSON",  str(100 * _MB))),
    "excel": int(os.getenv("UPLOAD_MAX_BYTES_EXCEL", str(25 * _MB))),
    "dicom": int(os.getenv("UPLOAD_MAX_BYTES_DICOM", str(100 * _MB))),
}
#: RSA-2048 OAEP output is exactly 256 bytes. Anything else is not a wrapped key
#: for these enclaves, and rejecting it here beats a decrypt failure at dispatch.
WRAPPED_KEY_BYTES = int(os.getenv("WRAPPED_KEY_BYTES", "256"))


def _err(title: str, description: str, code: int):
    return jsonify({"title": title, "description": description}), code


def _ceil_div(a: int, b: int) -> int:
    return -(-a // b)


def _digest_root(digests: list[str]) -> str:
    """SHA-256 over the concatenated raw per-chunk digests, in index order.

    Fed with the PLAINTEXT digests, because the enclave rebuilds this from what
    it decrypted. Must stay byte-identical to chunk_digest_root() in the
    enclave's enclave_direct_upload.py and chunkDigestRoot() in the browser.

    We recompute rather than trusting the client's value so a client that
    miscomputes it fails here, with a clear error, instead of inside an enclave
    much later.
    """
    joined = b"".join(bytes.fromhex(h) for h in digests)
    return hashlib.sha256(joined).hexdigest()


def register_job_routes(app, scheduler):

    def _owner_or_401():
        sub = auth.current_sub()
        return sub, (None if sub else _err("Unauthorized", "Authentication required.", 401))

    def _job_or_error(job_id: str, owner_sub: str):
        job = store.get_job(job_id)
        if job is None:
            return None, _err("Not found", "No such job.", 404)
        if job["owner_sub"] != owner_sub:
            # 404 rather than 403: telling a caller that someone else's job_id
            # exists is itself a leak.
            return None, _err("Not found", "No such job.", 404)
        return job, None

    def _store_wrapped_keys(job_id: str, wrapped_keys) -> tuple[int, object]:
        """Record keys the browser wrapped for one or more TEEs.

        Returns (count_stored, error_response_or_None). A key for an unknown TEE,
        or one whose fingerprint no longer matches, is skipped rather than
        rejected — the fleet may have rotated between the client fetching keys
        and submitting, and the remaining keys are still perfectly usable.
        """
        if not isinstance(wrapped_keys, dict):
            return 0, _err("Invalid body", "wrapped_keys must be an object keyed by tee_id.", 400)

        stored = 0
        for tee_id, entry in wrapped_keys.items():
            tee = store.get_tee(tee_id)
            if tee is None or not tee["key_fingerprint"]:
                continue
            if not isinstance(entry, dict):
                return 0, _err("Invalid body",
                               f"wrapped_keys[{tee_id}] must be an object.", 400)
            claimed = entry.get("key_fingerprint")
            if claimed and claimed != tee["key_fingerprint"]:
                continue
            try:
                wrapped = base64.b64decode(entry["wrapped_key"], validate=True)
                output_wrapped = (base64.b64decode(entry["output_wrapped_key"], validate=True)
                                  if entry.get("output_wrapped_key") else None)
            except (KeyError, binascii.Error, ValueError):
                return 0, _err("Invalid body",
                               f"wrapped_keys[{tee_id}].wrapped_key must be base64.", 400)
            if len(wrapped) != WRAPPED_KEY_BYTES:
                return 0, _err("Invalid wrapped key",
                               f"wrapped_keys[{tee_id}] must be {WRAPPED_KEY_BYTES} bytes "
                               "of RSA-OAEP output.", 400)
            store.put_wrapped_key(job_id, tee_id, wrapped, output_wrapped,
                                  tee["key_fingerprint"])
            stored += 1
        return stored, None

    # ── Fleet keys ────────────────────────────────────────────────────────────

    @app.route("/fleet/keys", methods=["GET"])
    def job_fleet_keys():
        """Public keys and attestation tokens for every currently attested TEE.

        The browser calls this *before* creating a job, verifies each `maa_jwt`,
        and wraps its data key once per TEE. Submitting all of those with the job
        is what lets the user close the tab: the scheduler can then dispatch to
        whichever TEE frees up without the browser being present.

        **The client must verify each token and take the public key from it**,
        using `public_key_pem` here only to check the two agree. If a client
        wraps against these keys on our say-so, this service becomes a key
        distributor able to substitute its own key and read every dataset — the
        one thing the architecture is built to prevent. We return the tokens
        precisely so that trust is never required.
        """
        _, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        keys = [
            {
                "tee_id": t["tee_id"],
                "public_key_pem": t["public_key_pem"],
                "key_fingerprint": t["key_fingerprint"],
                "maa_jwt": t["maa_jwt"],
                "jwt_exp": t["jwt_exp"],
            }
            for t in store.list_tees()
            if t["enabled"] and t["public_key_pem"] and (t["jwt_exp"] or 0) > store.now()
        ]
        return jsonify({"tees": keys, "count": len(keys)}), 200

    # ── Create ────────────────────────────────────────────────────────────────

    @app.route("/jobs", methods=["POST"])
    def job_create():
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized

        body = request.get_json(silent=True) or {}
        application = str(body.get("application", ""))
        if application not in model.APPLICATIONS:
            return _err("Invalid application",
                        f"application must be one of {list(model.APPLICATIONS)}.", 400)

        ingest_mode = str(body.get("ingest_mode", model.INGEST_BLOB))
        if ingest_mode not in model.INGEST_MODES:
            return _err("Invalid ingest_mode",
                        f"ingest_mode must be one of {sorted(model.INGEST_MODES)}.", 400)

        config_ciphertext = body.get("config_ciphertext")
        if not config_ciphertext:
            return _err("Missing payload", "config_ciphertext is required.", 400)

        fmt = str(body.get("format", "")).lower() or None
        if ingest_mode == model.INGEST_UPLOAD and fmt not in MAX_TOTAL_BYTES:
            return _err("Invalid format",
                        f"format must be one of {sorted(MAX_TOTAL_BYTES)} for uploads.", 400)

        job_id = store.create_job(owner_sub, application, ingest_mode, fmt=fmt)
        store.set_fields(
            job_id,
            config_ciphertext=str(config_ciphertext).encode("utf-8"),
            urls_ciphertext=(str(body["urls_ciphertext"]).encode("utf-8")
                             if body.get("urls_ciphertext") else None),
            base_iv=body.get("base_iv"),
            output_base_iv=body.get("output_base_iv"),
            filename=body.get("filename"),
        )
        wrapped_count = 0
        if body.get("wrapped_keys"):
            wrapped_count, key_error = _store_wrapped_keys(job_id, body["wrapped_keys"])
            if key_error:
                return key_error
            if wrapped_count == 0:
                # Every key was for a TEE we don't know or that has since
                # rotated. Say so rather than silently degrading to the
                # keep-your-tab-open path.
                return _err("No usable keys",
                            "None of the supplied wrapped_keys match a currently "
                            "attested TEE. Re-fetch /fleet/keys and wrap again.", 409)

        return jsonify({
            "job_id": job_id,
            "state": store.get_job(job_id)["state"],
            "ingest_mode": ingest_mode,
            "wrapped_for": sorted(store.wrapped_key_tees(job_id)),
        }), 201

    # ── Upload ────────────────────────────────────────────────────────────────

    @app.route("/jobs/<job_id>/upload/init", methods=["POST"])
    def job_upload_init(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["ingest_mode"] != model.INGEST_UPLOAD:
            return _err("Wrong ingest mode", "This job does not use direct upload.", 409)
        if job["state"] not in (model.CREATED, model.UPLOADING):
            return _err("Wrong state", f"Cannot upload to a job in state {job['state']}.", 409)

        body = request.get_json(silent=True) or {}
        cap = MAX_TOTAL_BYTES.get(job["format"])
        total_bytes = body.get("total_bytes")
        chunk_size = body.get("chunk_size")
        total_chunks = body.get("total_chunks")

        if not isinstance(total_bytes, int) or total_bytes <= 0:
            return _err("Invalid body", "total_bytes must be a positive integer.", 400)
        if not isinstance(chunk_size, int) or chunk_size <= 0 or chunk_size > MAX_CHUNK_BYTES:
            return _err("Invalid body",
                        f"chunk_size must be between 1 and {MAX_CHUNK_BYTES}.", 400)
        if cap is not None and total_bytes > cap:
            return _err("File too large", f"{job['format']} uploads are capped at {cap} bytes.", 413)
        if total_chunks != _ceil_div(total_bytes, chunk_size) or total_chunks > MAX_CHUNKS:
            return _err("Invalid chunking",
                        "total_chunks must equal ceil(total_bytes / chunk_size) "
                        f"and not exceed {MAX_CHUNKS}.", 400)

        try:
            spool.check_capacity(total_bytes)
        except spool.SpoolFull as e:
            logging.error("spool full: %s", e)
            return _err("Storage unavailable",
                        "The service cannot accept uploads right now. Try again later.", 507)

        base_iv = body.get("base_iv") or job["base_iv"]
        if not base_iv:
            return _err("Invalid body", "base_iv is required.", 400)

        spool.create(job_id)
        fields = dict(
            total_bytes=total_bytes, chunk_size=chunk_size, chunk_count=total_chunks,
            base_iv=base_iv,
            output_base_iv=body.get("output_base_iv") or job["output_base_iv"],
            filename=body.get("filename") or job["filename"],
            spool_path=spool.job_dir(job_id),
        )
        # Accepted here as well as at creation, because an upload-mode job's
        # blobUrl has to name its own upload ("enclave://upload/<job_id>") and
        # the client cannot know the job_id until we have minted it. This is the
        # first call after creation, so it is the earliest point the client can
        # encrypt that URL. Still opaque to us — we store the ciphertext.
        if body.get("urls_ciphertext"):
            fields["urls_ciphertext"] = str(body["urls_ciphertext"]).encode("utf-8")
        store.set_fields(job_id, **fields)
        if job["state"] == model.CREATED:
            store.set_state(job_id, model.UPLOADING, detail="upload started")
        return jsonify({"job_id": job_id, "total_chunks": total_chunks,
                        "received": store.received_chunks(job_id)}), 200

    @app.route("/jobs/<job_id>/upload/chunk/<int:index>", methods=["PUT"])
    def job_upload_chunk(job_id, index):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["state"] != model.UPLOADING:
            return _err("Wrong state", f"Cannot upload to a job in state {job['state']}.", 409)

        sha = request.headers.get("X-Chunk-SHA256")
        if not sha:
            return _err("Missing header", "X-Chunk-SHA256 is required.", 400)
        # The enclave verifies the decrypted chunk against this and builds the
        # whole-file commitment from it. We cannot check it — we have no key —
        # but without it the enclave rejects every chunk, so require it here
        # rather than failing at dispatch.
        plaintext_sha = request.headers.get("X-Chunk-Plaintext-SHA256")
        if not plaintext_sha:
            return _err("Missing header",
                        "X-Chunk-Plaintext-SHA256 is required: the enclave checks "
                        "the decrypted chunk against it.", 400)
        if index < 0 or index >= (job["chunk_count"] or MAX_CHUNKS):
            return _err("Invalid index", "Chunk index out of range.", 400)

        declared = request.headers.get("Content-Length")
        if declared:
            try:
                if int(declared) > MAX_CHUNK_BYTES:
                    return _err("Chunk too large",
                                f"Chunk exceeds the {MAX_CHUNK_BYTES}-byte limit.", 413)
            except ValueError:
                pass

        try:
            nbytes, digest = spool.write_chunk(
                job_id, index, request.stream, MAX_CHUNK_BYTES, sha
            )
        except spool.ChunkDigestMismatch as e:
            # Not logged with the digests: they are per-chunk fingerprints of
            # user ciphertext and there is no reason to persist them to the log.
            logging.warning("chunk digest mismatch on job %s chunk %s", job_id, index)
            return _err("Digest mismatch", str(e), 400)
        except ValueError as e:
            return _err("Chunk too large", str(e), 413)
        except OSError as e:
            logging.error("spool write failed for job %s chunk %s: %s", job_id, index, e)
            return _err("Storage error", "Could not store the chunk.", 507)

        store.record_chunk(job_id, index, digest, nbytes, plaintext_sha.lower())
        store.set_fields(job_id)  # touch updated_at so the sweeper sees progress
        return jsonify({"received": index, "bytes": nbytes}), 200

    @app.route("/jobs/<job_id>/upload/status", methods=["GET"])
    def job_upload_status(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        return jsonify({
            "job_id": job_id, "state": job["state"],
            "total_chunks": job["chunk_count"],
            "received": store.received_chunks(job_id),
            "bytes": store.spooled_bytes(job_id),
        }), 200

    @app.route("/jobs/<job_id>/upload/complete", methods=["POST"])
    def job_upload_complete(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["state"] != model.UPLOADING:
            return _err("Wrong state", f"Cannot complete a job in state {job['state']}.", 409)

        received = store.received_chunks(job_id)
        expected = list(range(job["chunk_count"] or 0))
        if received != expected:
            missing = sorted(set(expected) - set(received))
            return _err("Incomplete upload", f"Missing chunks: {missing}.", 409)

        computed = _digest_root(store.chunk_digests(job_id))
        declared = (request.get_json(silent=True) or {}).get("chunk_digest_root")
        if declared and declared.lower() != computed:
            return _err("Digest mismatch",
                        "chunk_digest_root does not match the chunks received.", 400)

        store.set_state(job_id, model.QUEUED, chunk_digest_root=computed,
                        detail="payload complete, queued")
        return jsonify({"job_id": job_id, "state": model.QUEUED,
                        "chunk_digest_root": computed,
                        "queue_position": store.queue_position(job_id)}), 200

    # ── Status ────────────────────────────────────────────────────────────────

    @app.route("/jobs/<job_id>", methods=["GET"])
    def job_get(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error

        body = {
            "job_id": job_id,
            "state": job["state"],
            "application": job["application"],
            "ingest_mode": job["ingest_mode"],
            "created_at": job["created_at"],
            "attempts": job["attempts"],
        }
        if job["state"] == model.QUEUED:
            body["queue_position"] = store.queue_position(job_id)

        if job["state"] == model.ASSIGNED:
            tee = store.get_tee(job["tee_id"])
            if tee:
                # The browser verifies this JWT and extracts the public key from
                # it. `public_key_pem` here is for comparison only — if it does
                # not match the token, the client must refuse to wrap.
                body["assignment"] = {
                    "tee_id": tee["tee_id"],
                    "public_key_pem": tee["public_key_pem"],
                    "key_fingerprint": tee["key_fingerprint"],
                    "maa_jwt": tee["maa_jwt"],
                    "key_deadline": job["key_deadline"],
                }
        if job["state"] == model.COMPLETED:
            body["output_url"] = job["output_url"]
        if job["error"]:
            body["error"] = job["error"]
        return jsonify(body), 200

    @app.route("/jobs", methods=["GET"])
    def job_list():
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        limit = min(int(request.args.get("limit", 50)), 200)
        return jsonify({"jobs": store.list_jobs(owner_sub, limit)}), 200

    @app.route("/jobs/<job_id>/events", methods=["GET"])
    def job_event_list(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        _, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        return jsonify({"events": store.list_events(job_id)}), 200

    # ── Key handoff ───────────────────────────────────────────────────────────

    @app.route("/jobs/<job_id>/key", methods=["POST"])
    def job_submit_key(job_id):
        """Accept the data key, wrapped by the browser for the assigned TEE.

        This is the moment the job becomes runnable. We store opaque RSA-OAEP
        ciphertext; there is no private key on this host that could open it.
        """
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["state"] != model.ASSIGNED:
            return _err("Wrong state",
                        f"A wrapped key is only accepted while ASSIGNED (job is {job['state']}).",
                        409)

        body = request.get_json(silent=True) or {}
        tee_id = body.get("tee_id")
        if tee_id != job["tee_id"]:
            # The browser wrapped for a different TEE than the one holding this
            # job — usually a stale assignment after a requeue. Wrapping again
            # for the current TEE is the fix, so say which one.
            return _err("Wrong TEE",
                        f"This job is assigned to {job['tee_id']}; re-wrap for that key.", 409)

        tee = store.get_tee(tee_id)
        if tee is None:
            return _err("Unknown TEE", "The assigned TEE is no longer registered.", 409)

        fingerprint = body.get("key_fingerprint")
        if fingerprint and fingerprint != tee["key_fingerprint"]:
            return _err("Stale key",
                        "The TEE has rotated its keypair; re-fetch the assignment and wrap again.",
                        409)

        try:
            wrapped = base64.b64decode(body["wrapped_key"], validate=True)
            output_wrapped = (base64.b64decode(body["output_wrapped_key"], validate=True)
                              if body.get("output_wrapped_key") else None)
        except (KeyError, binascii.Error, ValueError):
            return _err("Invalid body", "wrapped_key must be base64.", 400)

        if len(wrapped) != WRAPPED_KEY_BYTES:
            return _err("Invalid wrapped key",
                        f"Expected {WRAPPED_KEY_BYTES} bytes of RSA-OAEP output.", 400)

        store.put_wrapped_key(job_id, tee_id, wrapped, output_wrapped, tee["key_fingerprint"])
        store.set_state(job_id, model.KEYED, detail=f"wrapped key received for {tee_id}")
        return jsonify({"job_id": job_id, "state": model.KEYED}), 200

    # ── Cancel ────────────────────────────────────────────────────────────────

    @app.route("/jobs/<job_id>", methods=["DELETE"])
    def job_cancel(job_id):
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["state"] in model.TERMINAL:
            return jsonify({"job_id": job_id, "state": job["state"]}), 200
        try:
            if job["tee_id"]:
                store.release_tee(job["tee_id"])
            store.set_state(job_id, model.CANCELLED, detail="cancelled by owner")
        except model.IllegalTransition:
            return _err("Cannot cancel", f"Job is {job['state']}.", 409)
        store.drop_wrapped_keys(job_id)
        spool.destroy(job_id)
        return jsonify({"job_id": job_id, "state": model.CANCELLED}), 200

    # ── Enclave callback ──────────────────────────────────────────────────────

    @app.route("/internal/jobs/<job_id>/callback", methods=["POST"])
    def job_callback(job_id):
        """Completion signal from an enclave.

        Ground truth for whether a job finished; the scheduler's timeout is only
        a backstop for a TEE that died without reporting. Authenticated by a
        shared secret and should additionally be reachable only from the TEE
        subnet — an unauthenticated caller here could mark any job complete with
        an attacker-chosen output URL.
        """
        expected = os.getenv("TEE_CALLBACK_SECRET", "")
        if not expected or request.headers.get("X-Callback-Secret") != expected:
            return _err("Unauthorized", "Invalid callback credentials.", 401)

        body = request.get_json(silent=True) or {}
        scheduler.complete(job_id, body.get("output_url"), body.get("error"))
        return jsonify({"ok": True}), 200

    # ── Fleet ─────────────────────────────────────────────────────────────────

    @app.route("/fleet", methods=["GET"])
    def job_fleet():
        """Operational view. Deliberately excludes maa_jwt — it is large, and it
        belongs to whichever browser is verifying an assignment, not to a
        dashboard."""
        tees = [{k: v for k, v in t.items() if k != "maa_jwt"} for t in store.list_tees()]
        return jsonify({
            "tees": tees,
            "jobs": store.counts_by_state(),
            "auth_mode": auth.describe_mode(),
            "spool_free_bytes": spool.free_bytes(),
        }), 200
