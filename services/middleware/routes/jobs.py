"""Job API — everything the browser talks to.

The shape of the flow, and why it is shaped that way:

    GET  /attestation               -> verify ONCE, wrap for the middleware
    POST /jobs {wrapped_key}        -> job_id
    POST /jobs/<id>/upload/init     -> accept chunk plan
    PUT  /jobs/<id>/upload/chunk/N  -> ciphertext into the spool
    POST /jobs/<id>/upload/complete -> QUEUED   (the tab may close here)
    GET  /jobs/<id>                 -> QUEUED -> KEYED -> RUNNING -> COMPLETED

The browser must verify the MAA JWT from GET /attestation and take the public
key *from the verified token*, never from the `public_key` field beside it.
Trusting our copy would make this service a key distributor able to substitute a
key it holds the private half of — the one role a TEE design exists to remove.

What changed and why it matters to a client: there is no per-TEE wrapping any
more, and no waiting for an assignment. The user's data key is wrapped once, for
the middleware, and the tab can close as soon as the upload completes. The
scheduler attests whichever enclave it picks at dispatch time, with no browser
involvement at all.

Every route authorises against the job's `owner_sub`. Note the caveat in auth.py
about what that is currently worth.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import ipaddress
import json
import logging
import os

from flask import jsonify, request

import auth
from jobs import config, model, spool, store

_MB = 1024 * 1024

MAX_CHUNKS       = int(os.getenv("UPLOAD_MAX_CHUNKS", "16"))
MAX_CHUNK_BYTES  = int(os.getenv("UPLOAD_MAX_CHUNK_BYTES", str(64 * _MB + 64)))
#: Per-format upload caps, and — because `format` is validated against these
#: keys at job creation — the direct-upload format allow-list itself.
#:
#: csv/json/dicom carry the raised 300 MB cap: the transport never holds more
#: than 2xchunkSize, so the real cost is inside the enclave, whose tmpfs scratch
#: is grown to 2 GiB in the same deploy. Do not raise these past what that
#: scratch can hold (reassembled dataset + output container, plus pandas at
#: ~8-10x on-disk for a tabular run) — see docs/direct-upload-all-formats.md
#: §1.3a.
#:
#: excel and image stay at 25 MB, bounded by browser memory at preview time
#: (a zip workbook has no head slice; an image is decoded in full), not by the
#: transport — raising the enclave's headroom does nothing for them.
#:
#: The enclave enforces the same table independently (belt and braces); it is
#: the side that cannot be bypassed.
MAX_TOTAL_BYTES  = {
    "csv":   int(os.getenv("UPLOAD_MAX_BYTES_CSV",   str(300 * _MB))),
    "json":  int(os.getenv("UPLOAD_MAX_BYTES_JSON",  str(300 * _MB))),
    "excel": int(os.getenv("UPLOAD_MAX_BYTES_EXCEL", str(25 * _MB))),
    "dicom": int(os.getenv("UPLOAD_MAX_BYTES_DICOM", str(300 * _MB))),
    "image": int(os.getenv("UPLOAD_MAX_BYTES_IMAGE", str(25 * _MB))),
}
#: Caps for a FOLDER upload: many files of one `format`, sent as one
#: uncompressed tar named `<folder>.tar` (the UI's docs/folder-upload.md).
#:
#: A separate table, not a "tar" key in MAX_TOTAL_BYTES — that dict is also the
#: format allow-list, and `format` stays the member format, never "tar".
#:
#: The per-format caps above are per FILE. Excel and image are 25 MB because the
#: browser renders one whole file to preview it; for a folder it previews only
#: the sample, so that reason does not carry over. What binds here is enclave
#: scratch (tmpfs, 2 GiB of RAM):
#:
#:   dicom/image run per file. 1 GiB relies on the enclave streaming its
#:   output container instead of staging a copy, with scratch grown to ~3 GiB
#:   (tar + one member in and out + headroom). It is also the transport
#:   ceiling: 16 chunks x 64 MiB. Past it, MAX_CHUNKS too.
#:
#:   csv/json/excel are combined into ONE table and k-anonymised jointly;
#:   pandas holds that at ~8-10x on-disk, so 500 MB is ~4-5 GB of an 8 GiB
#:   enclave. More needs a bigger VM, not a bigger constant.
#:
#: The UI (direct_upload.maxFolderBytesByFormat) and the enclave carry the same
#: numbers; raise all three together.
MAX_FOLDER_BYTES = {
    "csv":   int(os.getenv("UPLOAD_MAX_FOLDER_BYTES_CSV",   str(500 * _MB))),
    "json":  int(os.getenv("UPLOAD_MAX_FOLDER_BYTES_JSON",  str(500 * _MB))),
    "excel": int(os.getenv("UPLOAD_MAX_FOLDER_BYTES_EXCEL", str(500 * _MB))),
    "dicom": int(os.getenv("UPLOAD_MAX_FOLDER_BYTES_DICOM", str(1024 * _MB))),
    "image": int(os.getenv("UPLOAD_MAX_FOLDER_BYTES_IMAGE", str(1024 * _MB))),
}


def _is_folder(filename) -> bool:
    """A folder bundle is named `<folder>.tar`; nothing else ends that way."""
    return isinstance(filename, str) and filename.lower().endswith(".tar")


def _is_blob_folder(filename) -> bool:
    """A cloud (blob-mode) folder job is named `<folder>/`.

    Its input URL is a blob prefix ending in "/", but that URL is encrypted and
    we never see it; the browser repeats the signal in the filename so this
    service can refuse what it must (DP) without reading the URL. The enclave
    acts on the URL's own trailing slash, not on this.
    """
    return isinstance(filename, str) and filename.endswith("/")


#: RSA-2048 OAEP output is exactly 256 bytes. Anything else is not a wrapped key
#: for these enclaves, and rejecting it here beats a decrypt failure at dispatch.
WRAPPED_KEY_BYTES = int(os.getenv("WRAPPED_KEY_BYTES", "256"))


def _ciphertext_json(value) -> bytes | None:
    """Serialise a client-supplied ciphertext blob to canonical JSON bytes.

    `str()` was doing this, and it is wrong the moment the client sends an
    object rather than a pre-serialised string: `str({"blobUrl": "..."})` is a
    Python repr with single quotes, which is not JSON. Nothing here noticed —
    the value is opaque to us — and it surfaced three hops away as the enclave
    failing to read its own bundle with "'str' object has no attribute 'get'",
    a message that points nowhere near this line.

    Accepts either shape: a dict/list is dumped, a string is assumed to already
    be JSON text and passed through unchanged.
    """
    if value is None:
        return None
    if isinstance(value, (dict, list)):
        return json.dumps(value).encode("utf-8")
    return str(value).encode("utf-8")


def _err(title: str, description: str, code: int):
    return jsonify({"title": title, "description": description}), code


def _ceil_div(a: int, b: int) -> int:
    return -(-a // b)


#: Networks the completion callback may arrive from. The fleet's private subnet,
#: plus loopback for anything running on the middleware host itself. Overridable
#: because the subnet is deployment-specific and a wrong value here fails every
#: job's callback — set CALLBACK_ALLOWED_CIDRS to a comma-separated list.
DEFAULT_CALLBACK_CIDRS = "10.30.0.0/16,127.0.0.0/8,::1/128"


def _callback_networks() -> list:
    raw = os.getenv("CALLBACK_ALLOWED_CIDRS", DEFAULT_CALLBACK_CIDRS)
    networks = []
    for entry in raw.split(","):
        entry = entry.strip()
        if not entry:
            continue
        try:
            networks.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            logging.error("ignoring unparseable CALLBACK_ALLOWED_CIDRS entry %r", entry)
    return networks


def _callback_source_allowed(remote_addr: str | None) -> bool:
    """Is this callback coming from the fleet?

    An empty allowlist means "do not check" — the escape hatch for a deployment
    whose topology this does not describe. It is deliberately something an
    operator has to ask for by setting CALLBACK_ALLOWED_CIDRS to an empty
    string, rather than what happens when a CIDR is mistyped.
    """
    networks = _callback_networks()
    if not networks:
        return True
    if not remote_addr:
        return False
    try:
        addr = ipaddress.ip_address(remote_addr)
    except ValueError:
        return False
    # An IPv4 address arriving over a dual-stack socket looks like ::ffff:10.30.1.4
    # and matches no IPv4 network until it is unmapped.
    if getattr(addr, "ipv4_mapped", None):
        addr = addr.ipv4_mapped
    return any(addr in net for net in networks)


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

    def _store_wrapped_key(job_id: str, body: dict) -> object | None:
        """Record the data key the browser wrapped for THIS middleware.

        One key, not a map keyed by TEE. The browser wraps for the middleware's
        attested public key — a party that exists before any enclave is chosen —
        so there is nothing to skip, nothing to fingerprint-match, and no way for
        a job to end up wrapped for a machine that has since rotated.

        Returns an error response, or None on success.
        """
        try:
            wrapped = base64.b64decode(body["wrapped_key"], validate=True)
            output_wrapped = (base64.b64decode(body["output_wrapped_key"], validate=True)
                              if body.get("output_wrapped_key") else None)
        except (KeyError, binascii.Error, ValueError):
            return _err("Invalid body",
                        "wrapped_key must be base64 RSA-OAEP output.", 400)
        if len(wrapped) != WRAPPED_KEY_BYTES:
            return _err("Invalid wrapped key",
                        f"wrapped_key must be {WRAPPED_KEY_BYTES} bytes of "
                        "RSA-OAEP output.", 400)
        if output_wrapped is not None and len(output_wrapped) != WRAPPED_KEY_BYTES:
            return _err("Invalid wrapped key",
                        f"output_wrapped_key must be {WRAPPED_KEY_BYTES} bytes of "
                        "RSA-OAEP output.", 400)
        store.put_wrapped_key(job_id, wrapped, output_wrapped)
        return None

    # ── Fleet keys ────────────────────────────────────────────────────────────
    #
    # GET /fleet/keys is gone. It handed out a public key and attestation per
    # enclave so the browser could wrap once per machine, and it was the reason
    # the tab had to stay open — or wrap five times. Its replacement is
    # GET /attestation (routes/attestation.py): one token to verify, one key to
    # wrap for. Clients still on /fleet/keys will get a 404, which is the
    # intended signal to move; silently serving stale enclave keys would be
    # worse than failing.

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

        # A DP query run once per file spends epsilon once per file, so over files
        # that share individuals the release is n x epsilon. The UI does not offer
        # folders in the DP flow and the enclave refuses them; this fails early.
        filename = body.get("filename")
        folder_job = (
            (ingest_mode == model.INGEST_UPLOAD and _is_folder(filename))
            or (ingest_mode == model.INGEST_BLOB and _is_blob_folder(filename))
        )
        if application == "dp" and folder_job:
            return _err("Folder not supported",
                        "Folder upload is not supported for differential privacy.", 400)
        # An uploaded folder always arrives as one <folder>.tar. A "<name>/" here
        # is a blob-mode name on an upload job: nothing would ever be sent that
        # matches it, so say so now rather than at init.
        if ingest_mode == model.INGEST_UPLOAD and _is_blob_folder(filename):
            return _err("Invalid filename",
                        "An uploaded folder is sent as <folder>.tar; a name ending in / "
                        "is only for a cloud (blob) folder.", 400)

        job_id = store.create_job(owner_sub, application, ingest_mode, fmt=fmt)
        store.set_fields(
            job_id,
            config_ciphertext=_ciphertext_json(config_ciphertext),
            urls_ciphertext=_ciphertext_json(body.get("urls_ciphertext")),
            base_iv=body.get("base_iv"),
            output_base_iv=body.get("output_base_iv"),
            filename=body.get("filename"),
            # 2026-11-22: only a literal true; anything else leaves the job as before.
            needs_ner=1 if body.get("needs_ner") is True else 0,
        )
        if body.get("wrapped_key"):
            key_error = _store_wrapped_key(job_id, body)
            if key_error:
                return key_error

        return jsonify({
            "job_id": job_id,
            "state": store.get_job(job_id)["state"],
            "ingest_mode": ingest_mode,
            "keyed": store.get_wrapped_key(job_id) is not None,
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
        # Folder-ness is fixed by the filename given at job creation. init may
        # still name the file (older clients create without one), but it may not
        # turn a job into a folder or back: the folder cap is larger than the
        # image/excel file caps, so a job created as x.png and initialised as
        # x.tar would otherwise buy itself 20x the limit.
        is_folder = _is_folder(job["filename"])
        if body.get("filename") is not None and _is_folder(body.get("filename")) != is_folder:
            return _err("Filename mismatch",
                        "A folder upload must be declared as <folder>.tar when the job is "
                        "created, and a file upload cannot become one at init.", 400)
        cap = (MAX_FOLDER_BYTES if is_folder else MAX_TOTAL_BYTES).get(job["format"])
        total_bytes = body.get("total_bytes")
        chunk_size = body.get("chunk_size")
        total_chunks = body.get("total_chunks")

        if not isinstance(total_bytes, int) or total_bytes <= 0:
            return _err("Invalid body", "total_bytes must be a positive integer.", 400)
        if not isinstance(chunk_size, int) or chunk_size <= 0 or chunk_size > MAX_CHUNK_BYTES:
            return _err("Invalid body",
                        f"chunk_size must be between 1 and {MAX_CHUNK_BYTES}.", 400)
        if cap is not None and total_bytes > cap:
            what = f"{job['format']} folder" if is_folder else job["format"]
            return _err("File too large", f"{what} uploads are capped at {cap} bytes.", 413)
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
            fields["urls_ciphertext"] = _ciphertext_json(body["urls_ciphertext"])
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

        # No `assignment` block any more. It existed so the browser could learn
        # which enclave to wrap for and verify that enclave's attestation. The
        # browser now verifies GET /attestation once, before the job exists, and
        # never needs to know which machine ends up running it.
        if job["state"] == model.COMPLETED:
            body["output_url"] = job["output_url"]
        if job["error"]:
            body["error"] = job["error"]

        # The enclave's own status payload for this run, captured at completion.
        #
        # This is what makes the job record a complete answer. Without it a
        # client had to ask the singleton /enclave/status for the actual result —
        # an endpoint that answers about whichever enclave replied, returns
        # nothing once that machine is deallocated, and can hand back another
        # user's run. Returned for any state that has one, so a failed run can
        # still explain itself.
        result = store.get_result(job_id)
        if result is not None:
            body["result"] = result
        return jsonify(body), 200

    @app.route("/jobs", methods=["GET"])
    def job_list():
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        limit = min(int(request.args.get("limit", 50)), 200)
        return jsonify({"jobs": store.list_jobs(owner_sub, limit)}), 200

    @app.route("/jobs", methods=["DELETE"])
    def job_history_clear():
        """Erase the caller's finished job history.

        Owner-scoped in the store, so this can never reach another user's rows.
        Jobs still in flight are deliberately kept -- the response reports both
        counts so the UI can say what actually happened instead of silently
        doing less than the user asked for.
        """
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        deleted = store.delete_jobs_for_owner(owner_sub)
        remaining = len(store.list_jobs(owner_sub, 200))
        return jsonify({"deleted": deleted, "remaining": remaining}), 200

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
        """Accept the data key, wrapped by the browser for this MIDDLEWARE.

        Normally the key arrives with POST /jobs and this endpoint is never
        touched. It remains for the case where a client uploads first and keys
        afterwards, and for re-keying a job that was created without one.

        The key is accepted at any pre-terminal state rather than only in a
        narrow window. There is no longer a TEE holding the job hostage waiting
        for it — an unkeyed job simply is not claimable, so it sits in the queue
        costing nothing until the key shows up.
        """
        owner_sub, unauthorized = _owner_or_401()
        if unauthorized:
            return unauthorized
        job, error = _job_or_error(job_id, owner_sub)
        if error:
            return error
        if job["state"] in model.TERMINAL:
            return _err("Wrong state",
                        f"Job is {job['state']}; it will not run again.", 409)

        body = request.get_json(silent=True) or {}
        key_error = _store_wrapped_key(job_id, body)
        if key_error:
            return key_error

        return jsonify({"job_id": job_id, "state": job["state"], "keyed": True}), 200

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
        a backstop for a TEE that died without reporting. An unauthenticated
        caller here could mark any job complete with an output URL of their
        choosing, so it is guarded twice: the caller must come from the fleet
        network *and* present the shared secret.

        Two independent factors because each covers the other's failure. The
        secret is shared across six machines and cannot be rotated atomically,
        so it is the kind of thing that leaks; the network check does not depend
        on secrecy at all. Equally, the network check alone would trust anything
        that reaches the subnet.
        """
        if not _callback_source_allowed(request.remote_addr):
            logging.warning("callback for %s refused from %s", job_id, request.remote_addr)
            return _err("Unauthorized", "Invalid callback credentials.", 401)

        expected = os.getenv("TEE_CALLBACK_SECRET", "")
        presented = request.headers.get("X-Callback-Secret", "")
        # compare_digest, not ==: the naive comparison returns as soon as two
        # bytes differ, which leaks the secret one byte at a time to a caller
        # who can time it. Cheap to get right, and this endpoint is reachable
        # from every machine in the fleet.
        if not expected or not hmac.compare_digest(presented, expected):
            return _err("Unauthorized", "Invalid callback credentials.", 401)

        body = request.get_json(silent=True) or {}
        scheduler.complete(
            job_id,
            body.get("output_url"),
            body.get("error"),
            # The enclave's status.json, verbatim. Optional so an older enclave
            # that does not send it still completes jobs normally.
            body.get("result"),
        )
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
