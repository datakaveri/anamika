"""The middleware's own keypair — the key users wrap their data keys for.

This is the hinge of the new trust model. Previously the browser wrapped its data
key for a *processing enclave*, which meant it had to know which of five machines
would run the job before any of them had been chosen. Now it wraps for the
middleware, once, and the middleware re-delivers the key to whichever enclave it
attests and dispatches to.

That makes this keypair long-lived by necessity: a job can sit queued while the
user's tab is closed, and the middleware may restart in that window. A fresh
keypair per start would strand every queued job with a key nobody can open.

Long-lived and on disk is the exposure that `sealed_key` addresses — the private
key is stored as AES-256-GCM ciphertext under a KEK sealed to this VM's vTPM
against PCR15, so a copied disk is inert without this machine's TPM.

Startup order is load-bearing:

    1. measure.measure(BASE_DIR)          extend code hash into PCR15
    2. measure.assert_matches_code(...)   refuse if PCR15 describes other code
    3. load_or_create()                   unseal, or generate and seal

Step 2 is what stops a key being sealed against a stale PCR15 — a failure that
looks fine until the next reboot and is unrecoverable by then.
"""

from __future__ import annotations

import base64
import hashlib
import logging
import os

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from . import measure, sealed_key

log = logging.getLogger(__name__)

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS_DIR = os.getenv("MIDDLEWARE_KEYS_DIR", os.path.join(BASE_DIR, "keys"))

PUBLIC_KEY_PATH = os.path.join(KEYS_DIR, "public_key.pem")
PRIVATE_KEY_PATH = os.path.join(KEYS_DIR, "private_key.pem")      # unsealed mode only
PRIVATE_KEY_ENC_PATH = os.path.join(KEYS_DIR, "private_key.enc")
KEK_PUB_PATH = os.path.join(KEYS_DIR, "kek.pub")
KEK_PRIV_PATH = os.path.join(KEYS_DIR, "kek.priv")


class IdentityError(RuntimeError):
    pass


def exists() -> bool:
    """True if a usable keypair is already on disk."""
    if not os.path.exists(PUBLIC_KEY_PATH):
        return False
    if sealed_key.enabled():
        return all(os.path.exists(p) for p in
                   (PRIVATE_KEY_ENC_PATH, KEK_PUB_PATH, KEK_PRIV_PATH))
    return os.path.exists(PRIVATE_KEY_PATH)


def public_key_b64() -> str:
    """The public key as bare single-line base64 DER SubjectPublicKeyInfo.

    The shape is load-bearing, not cosmetic. This exact string is what the
    attestation client copies into its payload and what the browser re-armours
    into a PEM to import — a stray `-----END PUBLIC KEY-----` here produces a key
    the UI cannot parse, which is a bug this codebase has already had once.
    """
    with open(PUBLIC_KEY_PATH) as fh:
        body = "".join(line for line in fh.read().splitlines()
                       if not line.startswith("-----")).strip()
    return body


def fingerprint() -> str:
    """SHA-256 over the DER SubjectPublicKeyInfo, hex."""
    return hashlib.sha256(base64.b64decode(public_key_b64())).hexdigest()


def load_or_create() -> str:
    """Return the public key, generating and sealing a keypair if there is none.

    A no-op on every start after the first — which is the point, since the key
    must outlive restarts.
    """
    os.makedirs(KEYS_DIR, exist_ok=True)
    # Directory only. A recursive chmod here would clobber the per-file modes
    # that sealed_key sets on the KEK blobs.
    os.chmod(KEYS_DIR, 0o700)

    if exists():
        # Checked here rather than lazily, so a deploy that invalidated the
        # sealed key fails at startup where an operator will see it, not at the
        # first dispatch after someone has already uploaded a dataset.
        verify_usable()
        log.info("reusing middleware keypair (fingerprint %s…)", fingerprint()[:16])
        return public_key_b64()

    if sealed_key.enabled() and not sealed_key.tpm_available():
        raise IdentityError(
            "KEY_SEALING is on but the vTPM is unreachable — refusing to write a "
            "long-lived private key in the clear. Set KEY_SEALING=off only for "
            "development."
        )

    # Loud and immediate, rather than silent until the next reboot.
    if sealed_key.enabled():
        measure.assert_matches_code(BASE_DIR)

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    # Encoded from DER directly rather than by slicing PEM armour off a string:
    # the slicing version left the trailing marker attached and depended on a
    # second stripping pass that could go missing.
    public_b64 = base64.b64encode(
        private_key.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    ).decode()

    pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.TraditionalOpenSSL,
        encryption_algorithm=serialization.NoEncryption(),
    )

    with open(PUBLIC_KEY_PATH, "w") as fh:
        fh.write(public_b64)
    os.chmod(PUBLIC_KEY_PATH, 0o644)

    if sealed_key.enabled():
        sealed_key.seal_private_key(pem, KEK_PUB_PATH, KEK_PRIV_PATH, PRIVATE_KEY_ENC_PATH)
        log.info("middleware private key sealed to the vTPM under PCR%s", measure.CODE_PCR)
    else:
        log.warning(
            "KEY_SEALING=off — writing the middleware private key to disk in the "
            "CLEAR. Never do this on a deployed machine."
        )
        with open(PRIVATE_KEY_PATH, "wb") as fh:
            fh.write(pem)
        os.chmod(PRIVATE_KEY_PATH, 0o600)

    log.info("generated middleware keypair (fingerprint %s…)", fingerprint()[:16])
    return public_b64


#: Result of the startup self-test, computed once. None until checked.
_usable: bool | None = None


def verify_usable() -> None:
    """Prove the private key can actually be recovered and used, right now.

    This closes a failure mode that is invisible without it. `public_key.pem` is
    plaintext and always readable, so the middleware can advertise a key — and
    mint a perfectly valid attestation vouching for it — while the matching
    private key is unrecoverable because PCR15 moved since it was sealed. Every
    surface looks healthy: the service is up, /attestation returns 200, the
    fingerprint is unchanged. Users wrap their data keys for a key nobody can
    open, and the failure only surfaces at dispatch, after they have uploaded.

    Any middleware code change moves PCR15, so this is not a remote possibility;
    it is the expected consequence of a deploy without a re-key.

    A full wrap/unwrap round trip rather than just unsealing: it also catches a
    public and private key that have drifted out of correspondence, which is
    what a half-completed key generation would leave behind.
    """
    global _usable
    probe = os.urandom(32)
    try:
        public = serialization.load_der_public_key(base64.b64decode(public_key_b64()))
        wrapped = public.encrypt(
            probe,
            padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()),
                         algorithm=hashes.SHA256(), label=None),
        )
        if unwrap(wrapped) != probe:
            raise IdentityError("private key does not match the advertised public key")
    except IdentityError:
        _usable = False
        raise
    except Exception as e:
        _usable = False
        raise IdentityError(
            "the middleware's private key cannot be used, so any key wrapped for "
            "its public key would be unopenable.\n"
            f"  Cause: {e}\n"
            "  Most likely: middleware code changed, so PCR15 no longer matches "
            "what the key was sealed against.\n"
            "  Fix: reboot, delete keys/, and let the service generate a new "
            "keypair — then republish the reference values, because PCR15 has "
            "changed and every client's policy is now stale."
        ) from e
    _usable = True


def is_usable() -> bool:
    """Cached answer to `verify_usable`, for per-request checks.

    Cached because unsealing is a TPM round trip and this is consulted on every
    /attestation call; the underlying state cannot change without a restart or a
    reboot, both of which reset it.
    """
    global _usable
    if _usable is None:
        try:
            verify_usable()
        except IdentityError:
            log.exception("middleware identity self-test failed")
    return bool(_usable)


def _private_key_pem() -> bytes:
    if sealed_key.enabled():
        return sealed_key.load_private_key(KEK_PUB_PATH, KEK_PRIV_PATH, PRIVATE_KEY_ENC_PATH)
    with open(PRIVATE_KEY_PATH, "rb") as fh:
        return fh.read()


def unwrap(wrapped: bytes) -> bytes:
    """RSA-OAEP-decrypt a data key the browser wrapped for this middleware.

    Callers must zeroise the result once it has been deposited into an enclave.
    The plaintext key exists in this process only between here and that deposit,
    and never touches disk or a log — that time window is the whole of the
    middleware's blast radius under the new trust model.
    """
    key = serialization.load_pem_private_key(_private_key_pem(), password=None)
    return key.decrypt(
        wrapped,
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=None,
        ),
    )
