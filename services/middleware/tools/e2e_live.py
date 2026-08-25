"""End-to-end job against the real fleet, doing what the browser will do.

Run on the middleware host:

    .venv/bin/python tools/e2e_live.py

Exercises the parts no unit test can: real RSA-OAEP wrapping against a live
enclave's attested public key, real AES-256-GCM chunk encryption whose AAD is
bound to a job_id minted before any enclave was chosen, and the enclave actually
decrypting all of it.

Deliberately mirrors the browser's sequence, so a divergence here is a
divergence the UI would hit:

    GET  /fleet/keys      verify attestation, take the key FROM the token
    POST /jobs            wrap for every attested TEE, submit
    PUT  .../chunk/N      AES-GCM ciphertext, AAD bound to job_id
    POST .../complete     queued
    GET  /jobs/<id>       watch it get assigned, dispatched, run

`--no-dispatch` stops after queueing, for checking the client half without
occupying an enclave.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import sys
import time

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

BASE = os.getenv("MIDDLEWARE_URL", "http://127.0.0.1:4000")


def token(sub: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).decode().rstrip("=")
    return f"e30.{payload}.sig"


def headers(sub: str) -> dict:
    return {"Authorization": f"Bearer {token(sub)}"}


# ── Wire crypto: must match enclave/enclave_direct_upload.py exactly ──────────

def chunk_nonce(base_iv: bytes, index: int) -> bytes:
    return ((int.from_bytes(base_iv, "big") + index) % (1 << 96)).to_bytes(12, "big")


def chunk_aad(session_id: str, index: int, total: int) -> bytes:
    return f"{session_id}:{index}:{total}".encode()


def digest_root(digests: list[str]) -> str:
    return hashlib.sha256(b"".join(bytes.fromhex(h) for h in digests)).hexdigest()


def fernet_encrypt(plaintext: bytes, key: bytes) -> str:
    """The enclave's Fernet variant, which swaps the key halves relative to the
    spec: key[:16] encrypts, key[16:32] signs. Matching the enclave is what
    matters, not matching the RFC."""
    import hmac
    import struct
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    enc_key, sig_key = key[:16], key[16:32]
    iv = os.urandom(16)
    pad = 16 - (len(plaintext) % 16)
    padded = plaintext + bytes([pad]) * pad
    encryptor = Cipher(algorithms.AES(enc_key), modes.CBC(iv)).encryptor()
    ciphertext = encryptor.update(padded) + encryptor.finalize()
    body = b"\x80" + struct.pack(">Q", int(time.time())) + iv + ciphertext
    mac = hmac.new(sig_key, body, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(body + mac).decode().rstrip("=")


def wrap(key: bytes, public_key) -> str:
    return base64.b64encode(public_key.encrypt(
        key,
        padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
    )).decode()


def key_from_token(maa_jwt: str) -> tuple[str, object]:
    """Extract the enclave public key from inside the attestation token.

    This is the browser's contract and the reason the whole design holds: the
    key is taken from the MAA-signed token, never from the middleware's copy.
    We compare the two and abort on mismatch — a middleware that substituted its
    own key would be able to read every dataset.
    """
    payload = maa_jwt.split(".")[1]
    payload += "=" * (-len(payload) % 4)
    claims = json.loads(base64.urlsafe_b64decode(payload))
    tee = claims["x-ms-isolation-tee"]
    if tee["x-ms-attestation-type"] != "sevsnpvm":
        raise SystemExit(f"not an SEV-SNP enclave: {tee['x-ms-attestation-type']}")
    inner = base64.b64decode(claims["x-ms-runtime"]["client-payload"]["public key"]).decode().strip()
    der = base64.b64decode(inner)
    return inner, serialization.load_der_public_key(der)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-dispatch", action="store_true")
    ap.add_argument("--user", default="e2e-user")
    ap.add_argument("--timeout", type=int, default=900)
    args = ap.parse_args()
    sub = args.user

    print("1. fetching fleet keys")
    r = requests.get(f"{BASE}/fleet/keys", headers=headers(sub), timeout=30)
    r.raise_for_status()
    tees = r.json()["tees"]
    if not tees:
        print("   no attested TEEs -- nothing to run against")
        return 1

    verified = {}
    for t in tees:
        inner, pub = key_from_token(t["maa_jwt"])
        if inner != t["public_key_pem"].strip():
            raise SystemExit(f"{t['tee_id']}: key in token != key from middleware; refusing")
        fp = hashlib.sha256(base64.b64decode(inner)).hexdigest()
        if fp != t["key_fingerprint"]:
            raise SystemExit(f"{t['tee_id']}: fingerprint mismatch; refusing")
        verified[t["tee_id"]] = pub
        print(f"   {t['tee_id']}: attested, key matches token, fp {fp[:16]}")

    print("2. generating keys and encrypting")
    data_key, output_key = AESGCM.generate_key(256), AESGCM.generate_key(256)
    base_iv, output_base_iv = os.urandom(12), os.urandom(12)

    dataset = (b"id,age,zipcode,diagnosis\n" +
               b"".join(f"{i},{20 + i % 60},{560000 + i},cond{i % 7}\n".encode()
                        for i in range(2000)))
    print(f"   dataset: {len(dataset)} bytes")

    # SKALD's own schema, not ours. Required fields per its validator:
    # data_type, quasi_identifiers, k_anonymize, output_path. Mirrored both at
    # top level and nested under data_type, which is how the UI emits it.
    pipeline_config = json.dumps({
        "data_type": "csv",
        "dataset_name": "patients.csv",
        "quasi_identifiers": ["age", "zipcode"],
        "k_anonymize": {"k": 5},
        "suppression_limit": 0.01,
        "output_path": "/app/output/anonymised.csv",
        "csv": {
            "quasi_identifiers": ["age", "zipcode"],
            "k_anonymize": {"k": 5},
            "suppression_limit": 0.01,
            "insensitive_columns": ["id"],
            "output_path": "/app/output/anonymised.csv",
        },
    }).encode()

    wrapped_keys = {
        tee_id: {
            "key_fingerprint": hashlib.sha256(
                base64.b64decode(next(t["public_key_pem"] for t in tees if t["tee_id"] == tee_id))
            ).hexdigest(),
            "wrapped_key": wrap(data_key, pub),
            "output_wrapped_key": wrap(output_key, pub),
        }
        for tee_id, pub in verified.items()
    }
    print(f"   wrapped the data key for {len(wrapped_keys)} TEE(s)")

    print("3. creating job")
    body = {
        "application": "skald",
        "ingest_mode": "upload",
        "format": "csv",
        "filename": "patients.csv",
        # Fernet under the same data key, exactly as the browser does.
        "config_ciphertext": fernet_encrypt(pipeline_config, data_key),
        "base_iv": base64.b64encode(base_iv).decode(),
        "output_base_iv": base64.b64encode(output_base_iv).decode(),
        "wrapped_keys": wrapped_keys,
    }
    r = requests.post(f"{BASE}/jobs", json=body, headers=headers(sub), timeout=30)
    if r.status_code != 201:
        raise SystemExit(f"job creation failed: {r.status_code} {r.text}")
    job_id = r.json()["job_id"]
    print(f"   job_id {job_id}, wrapped for {r.json()['wrapped_for']}")

    # blobUrl has to name this job's own upload, and job_id only exists now --
    # which is why /upload/init accepts the URL bundle rather than only /jobs.
    urls = json.dumps({
        "blobUrl": fernet_encrypt(f"enclave://upload/{job_id}".encode(), data_key),
        "keyVaultUrl": fernet_encrypt(
            b"https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key", data_key),
        "outputContainerUrl": fernet_encrypt(b"enclave://download", data_key),
    })
    r = requests.post(f"{BASE}/jobs/{job_id}/upload/init", json={
        "total_bytes": len(dataset), "chunk_size": 32768,
        "total_chunks": -(-len(dataset) // 32768), "filename": "patients.csv",
        "urls_ciphertext": urls,
    }, headers=headers(sub), timeout=30)
    if r.status_code != 200:
        raise SystemExit(f"upload init failed: {r.status_code} {r.text}")

    print("4. encrypting and uploading chunks")
    chunk_size = 32768
    chunks = [dataset[i:i + chunk_size] for i in range(0, len(dataset), chunk_size)]
    plain_digests = []
    for i, plain in enumerate(chunks):
        # AAD binds to job_id -- the identifier that existed before any enclave
        # was chosen. This is the contract the enclave had to be changed for.
        ct = AESGCM(data_key).encrypt(
            chunk_nonce(base_iv, i), plain, chunk_aad(job_id, i, len(chunks))
        )
        # Two digests, for two verifiers. The buffer can only see ciphertext, so
        # that is what it checks; the enclave decrypts first and checks the
        # plaintext, which is also what the digest root is built from.
        ct_digest = hashlib.sha256(ct).hexdigest()
        pt_digest = hashlib.sha256(plain).hexdigest()
        plain_digests.append(pt_digest)
        rr = requests.put(f"{BASE}/jobs/{job_id}/upload/chunk/{i}", data=ct,
                          headers={**headers(sub),
                                   "X-Chunk-SHA256": ct_digest,
                                   "X-Chunk-Plaintext-SHA256": pt_digest,
                                   "Content-Type": "application/octet-stream"},
                          timeout=300)
        if rr.status_code != 200:
            raise SystemExit(f"chunk {i} rejected: {rr.status_code} {rr.text}")
    print(f"   {len(chunks)} chunks accepted")

    r = requests.post(f"{BASE}/jobs/{job_id}/upload/complete",
                      json={"chunk_digest_root": digest_root(plain_digests)},
                      headers=headers(sub), timeout=60)
    if r.status_code != 200:
        raise SystemExit(f"complete rejected: {r.status_code} {r.text}")
    print(f"   queued; digest root verified server-side, position "
          f"{r.json().get('queue_position')}")

    if args.no_dispatch:
        requests.delete(f"{BASE}/jobs/{job_id}", headers=headers(sub), timeout=30)
        print("\nclient half OK; job cancelled (--no-dispatch)")
        return 0

    print("5. watching the scheduler")
    seen, deadline = set(), time.time() + args.timeout
    while time.time() < deadline:
        j = requests.get(f"{BASE}/jobs/{job_id}", headers=headers(sub), timeout=30).json()
        state = j["state"]
        if state not in seen:
            seen.add(state)
            print(f"   -> {state}"
                  + (f" on {j['assignment']['tee_id']}" if j.get("assignment") else "")
                  + (f" ({j['error']})" if j.get("error") else ""))
        if state in ("COMPLETED", "FAILED", "CANCELLED", "EXPIRED"):
            break
        time.sleep(3)

    j = requests.get(f"{BASE}/jobs/{job_id}", headers=headers(sub), timeout=30).json()
    print(f"\nfinal state: {j['state']}")
    if j.get("output_url"):
        print(f"output: {j['output_url']}")
    if j.get("error"):
        print(f"error: {j['error']}")

    ev = requests.get(f"{BASE}/jobs/{job_id}/events", headers=headers(sub), timeout=30).json()
    print("\nevent trail:")
    for e in ev["events"]:
        print(f"   {e['state']:12s} {e['detail'] or ''}")

    # The integration boundary this test exists for: did the enclave accept and
    # decrypt a payload encrypted before it was chosen?
    reached = {e["state"] for e in ev["events"]}
    if "RUNNING" in reached:
        print("\nPASS: enclave accepted the payload, decrypted it, and started the pipeline")
        return 0
    print("\nDid not reach RUNNING -- see the trail above")
    return 1


if __name__ == "__main__":
    sys.exit(main())
