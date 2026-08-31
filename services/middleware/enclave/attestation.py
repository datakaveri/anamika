"""Mint and cache the middleware's own MAA attestation token.

This is the token the browser verifies before wrapping a data key for us. It is
the *only* thing standing behind the middleware's new ability to decrypt user
data, so the honest framing is: if the browser does not check this, the design is
strictly worse than the one it replaces.

Why the token is cached rather than minted per request. Minting takes a round
trip to MAA and a TPM quote — seconds — and the page that shows the attestation
panel is the first thing a user loads. A per-request mint would put that latency
on every page load, and would let an unauthenticated caller drive TPM work.

What caching costs, stated plainly. A cached token carries a nonce *we* chose,
not one the browser chose, so it does not prove liveness at the moment the
browser looks at it — only that this machine attested within the token's
lifetime. That is a weaker property than the middleware demands of the
processing enclaves, where a middleware-chosen nonce is mandatory. It is
acceptable here because the token still binds the middleware's long-lived public
key: a replayed token cannot substitute a different key without breaking MAA's
signature, and it is that key, not the token's freshness, that the browser's
wrap depends on. Freshness is still bounded by `exp`, which the browser checks.

`GET /attestation` serves this. `attest.py` verifies tokens coming the *other*
way, from processing enclaves — the two are deliberately separate: this module
never verifies, and that one never mints.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import secrets
import subprocess
import threading
import time

from . import identity, measure

log = logging.getLogger(__name__)

BASE_DIR = identity.BASE_DIR
CLIENT_DIR = os.getenv("ATTESTATION_CLIENT_DIR", os.path.join(BASE_DIR, "guest_attestation"))
CLIENT_BIN = os.path.join(CLIENT_DIR, "AttestationClient")

#: Where the PCR snapshot is written for the client to pick up. Inside keys/ so
#: it inherits 0700 and is excluded from the code measurement — it is machine
#: state, and measuring it would make PCR15 depend on PCR15.
PCR_VALUES_PATH = os.path.join(identity.KEYS_DIR, "pcr_values.json")

#: Cached token, shared across gunicorn workers so N workers do not each drive
#: their own TPM quote.
TOKEN_CACHE_PATH = os.path.join(identity.KEYS_DIR, "attestation_token.json")

#: Re-mint when this little of the token's lifetime remains. Generous: MAA
#: tokens last hours, and a browser that fetches a token seconds before it
#: expires would fail validation through no fault of the user's.
REFRESH_MARGIN_SECONDS = int(os.getenv("ATTESTATION_REFRESH_MARGIN", "1800"))

MINT_TIMEOUT = int(os.getenv("ATTESTATION_MINT_TIMEOUT", "120"))

_lock = threading.Lock()


class AttestationMintError(RuntimeError):
    """This machine could not produce a token describing itself."""


def _decode_exp(token: str) -> int:
    """`exp` out of a JWT body without verifying it.

    Safe precisely because it is not a security decision — it only tells us when
    to mint the next one. The browser verifies the signature over this same
    claim.
    """
    try:
        body = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        return int(claims["exp"])
    except (IndexError, ValueError, KeyError, TypeError) as e:
        raise AttestationMintError(f"minted token has no usable exp claim: {e}") from e


def _write_pcr_snapshot() -> None:
    """Refresh the PCR file the attestation client folds into its payload."""
    values = measure.pcr_snapshot()
    tmp = f"{PCR_VALUES_PATH}.tmp"
    with open(tmp, "w") as fh:
        json.dump(values, fh)
    os.replace(tmp, PCR_VALUES_PATH)


def mint(nonce: str | None = None) -> dict:
    """Run the attestation client and return a fresh token record.

    Bypasses the cache entirely. Used for the periodic refresh, and available for
    a caller that genuinely needs a nonce of its own choosing.
    """
    if not os.path.exists(CLIENT_BIN):
        raise AttestationMintError(
            f"no attestation client at {CLIENT_BIN} — run guest_attestation/setup.sh"
        )
    if not os.path.exists(identity.PUBLIC_KEY_PATH):
        raise AttestationMintError(
            "no middleware public key yet; call identity.load_or_create() first"
        )

    nonce = nonce or secrets.token_hex(32)
    _write_pcr_snapshot()

    env = {
        **os.environ,
        "ATTEST_PUBLIC_KEY_PATH": identity.PUBLIC_KEY_PATH,
        "ATTEST_PCR_VALUES_PATH": PCR_VALUES_PATH,
    }

    # sudo: the client reads the TPM. `-E` so the two path variables survive —
    # sudo scrubs the environment by default, and this codebase has already been
    # bitten once by exactly that (the enclave's callback config).
    try:
        result = subprocess.run(
            ["sudo", "-E", CLIENT_BIN, "-n", nonce, "-o", "token"],
            cwd=CLIENT_DIR, env=env, capture_output=True, text=True,
            check=False, timeout=MINT_TIMEOUT,
        )
    except subprocess.TimeoutExpired as e:
        raise AttestationMintError(f"attestation client timed out after {MINT_TIMEOUT}s") from e

    token = result.stdout.strip()
    if result.returncode != 0 or token.count(".") != 2:
        detail = result.stderr.strip() or token or "no output"
        raise AttestationMintError(f"attestation client failed: {detail}")

    record = {
        "maa_jwt": token,
        "public_key": identity.public_key_b64(),
        "fingerprint": identity.fingerprint(),
        "nonce": nonce,
        "exp": _decode_exp(token),
        "minted_at": int(time.time()),
    }
    log.info("minted middleware attestation, expires in %ds", record["exp"] - time.time())
    return record


def _read_cache() -> dict | None:
    try:
        with open(TOKEN_CACHE_PATH) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _write_cache(record: dict) -> None:
    tmp = f"{TOKEN_CACHE_PATH}.tmp"
    with open(tmp, "w") as fh:
        json.dump(record, fh)
    os.chmod(tmp, 0o644)
    # Atomic: a worker reading the cache concurrently sees either the old
    # complete record or the new one, never a half-written file.
    os.replace(tmp, TOKEN_CACHE_PATH)


def _is_fresh(record: dict | None) -> bool:
    if not record or "exp" not in record:
        return False
    if record.get("fingerprint") != identity.fingerprint():
        # The keypair changed under us. A token vouching for the old key would
        # send the browser wrapping for a key we can no longer open.
        log.warning("cached attestation is for a stale keypair; re-minting")
        return False
    return record["exp"] - time.time() > REFRESH_MARGIN_SECONDS


def current(force: bool = False) -> dict:
    """The middleware's attestation, minting or refreshing if needed."""
    if not force:
        cached = _read_cache()
        if _is_fresh(cached):
            return cached

    with _lock:
        # Re-check under the lock: another thread may have minted while this one
        # waited, and TPM quotes are expensive enough to be worth not repeating.
        if not force:
            cached = _read_cache()
            if _is_fresh(cached):
                return cached

        record = mint()
        _write_cache(record)
        return record
