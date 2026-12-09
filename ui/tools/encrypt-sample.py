#!/usr/bin/env python3
"""
Encrypt a sample dataset into the .enc form the sample blobs use.

The sample blobs in `encrypted-data/` are Fernet tokens: AES-128-CBC with an
HMAC-SHA256 tag, base64url-encoded, over the PKCS7-padded file. The enclave
fetches the key from Azure Key Vault at
`.../secrets/dataset-encryption-key/<version>` (see KEY_VAULT_URL in
LocalDataSelector.tsx), so re-encrypting a sample needs that same key.

The key is NOT in this repo and must not be committed. Pass it in the
environment:

    export SPIDER_SAMPLE_KEY="<the Fernet key from Key Vault>"

Verify the key before trusting any output — this decrypts a sample you already
have both halves of and compares:

    python3 tools/encrypt-sample.py --verify

Then encrypt:

    python3 tools/encrypt-sample.py \
        public/samples/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm \
        encrypted-samples/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm.enc

Upload the result to the `encrypted-data` container under the SAME filename the
sample's `inputBlobUrl` already points at, so no UI change is needed.

`encrypted-samples/` is scratch space and is gitignored. The container is the
authoritative copy: the UI fetches every sample from `encrypted-data/`, never
from this repository. Anything left in that directory is a local by-product.

Fernet holds the whole plaintext and its ciphertext in memory at once, so peak
is roughly 3x the file size. Fine for a 13 MB sample; do not point this at a
300 MB dataset.
"""

import argparse
import os
import sys

try:
    from cryptography.fernet import Fernet, InvalidToken
except ImportError:
    sys.exit("cryptography is not installed:  pip install cryptography")

KEY_ENV = "SPIDER_SAMPLE_KEY"

# A pair we hold both halves of, used to prove the key is the right one. The
# ciphertext is NOT committed - encrypted-samples/ is scratch space. verify()
# prints the command to fetch it from the container if it is absent.
VERIFY_PLAINTEXT = "public/samples/chest_xray_burned_in_sample_1_2b67506e-7168-4.dcm"
VERIFY_CIPHERTEXT = "encrypted-samples/chest_xray_burned_in_sample_1_2b67506e-7168-4.dcm.enc"


def load_key() -> Fernet:
    key = os.environ.get(KEY_ENV, "").strip()
    if not key:
        sys.exit(
            f"{KEY_ENV} is not set.\n"
            f'  export {KEY_ENV}="<Fernet key from Key Vault secret dataset-encryption-key>"\n'
            "Passed in the environment, not as an argument, so it stays out of shell\n"
            "history and out of `ps` output."
        )
    try:
        return Fernet(key.encode())
    except Exception as exc:
        sys.exit(f"{KEY_ENV} is not a valid Fernet key ({exc}). Expected 32 url-safe base64 bytes.")


def verify(fernet: Fernet) -> None:
    """Decrypt a known sample and compare, so a wrong key fails here and not in the enclave."""
    if not os.path.exists(VERIFY_PLAINTEXT):
        sys.exit(f"Cannot verify: {VERIFY_PLAINTEXT} is missing.")
    if not os.path.exists(VERIFY_CIPHERTEXT):
        sys.exit(
            f"Cannot verify: {VERIFY_CIPHERTEXT} is missing.\n"
            "encrypted-samples/ is scratch space and is no longer committed - the\n"
            "authoritative copies live in the encrypted-data container. Fetch the\n"
            "reference ciphertext, then re-run:\n"
            "  mkdir -p encrypted-samples && az storage blob download \\\n"
            "    --account-name anondata2 --auth-mode login \\\n"
            "    --container-name encrypted-data \\\n"
            f"    --name {os.path.basename(VERIFY_CIPHERTEXT)} \\\n"
            f"    --file {VERIFY_CIPHERTEXT}"
        )

    token = open(VERIFY_CIPHERTEXT, "rb").read()
    expected = open(VERIFY_PLAINTEXT, "rb").read()
    try:
        # ttl=None: these tokens are months old and Fernet would otherwise reject
        # them on age. Age is not what is being checked here.
        actual = fernet.decrypt(token, ttl=None)
    except InvalidToken:
        sys.exit(
            "Key does NOT match the existing samples — Fernet rejected the token.\n"
            "Wrong secret, or the wrong version of it. Do not encrypt anything with it:\n"
            "the enclave would fetch the real key and fail to decrypt the result."
        )

    if actual != expected:
        sys.exit("Key decrypts but the plaintext does not match. Do not use it.")
    print(f"Key verified against {os.path.basename(VERIFY_CIPHERTEXT)} ({len(expected):,} bytes).")


def encrypt(fernet: Fernet, src: str, dst: str) -> None:
    if not os.path.exists(src):
        sys.exit(f"{src} does not exist.")
    plaintext = open(src, "rb").read()
    token = fernet.encrypt(plaintext)

    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    with open(dst, "wb") as fh:
        fh.write(token)

    # Round-trip before reporting success: an .enc that cannot be decrypted looks
    # exactly like one that can until the enclave tries, an hour later.
    if fernet.decrypt(open(dst, "rb").read(), ttl=None) != plaintext:
        sys.exit(f"{dst} did not round-trip. Not usable — investigate before uploading.")

    print(f"{src}  ->  {dst}")
    print(f"  plaintext {len(plaintext):,} bytes  ->  token {len(token):,} bytes")
    print("  round-trip verified")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("src", nargs="?", help="plaintext file to encrypt")
    parser.add_argument("dst", nargs="?", help="output .enc path")
    parser.add_argument(
        "--verify",
        action="store_true",
        help="only check the key against a known sample, encrypt nothing",
    )
    args = parser.parse_args()

    fernet = load_key()
    verify(fernet)

    if args.verify:
        return
    if not args.src or not args.dst:
        sys.exit("Give both a source and a destination, or use --verify on its own.")
    encrypt(fernet, args.src, args.dst)


if __name__ == "__main__":
    main()
