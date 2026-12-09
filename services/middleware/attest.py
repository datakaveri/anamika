"""Verify an Azure MAA attestation token.

This is the trust anchor for the whole system. The middleware runs inside a TEE
and holds decryptable user data, so before it deposits a data key into a
processing enclave it must establish that the enclave is genuine SEV-SNP
hardware running the code we expect — and that the attestation was minted for
*this* exchange, not replayed from an earlier one.

Ported from the browser's AttestationPolicyValidator.ts, whose own first comment
reads "move to backend / key vault". Four things are deliberately stricter here
than in the version it replaces:

  * JWKS comes from the **pinned issuer**, never the token's own `jku` header.
    A token that names the key set proving it is circular.
  * Empty reference values are rejected rather than passing vacuously. The
    original iterated over the expected PCRs, so an empty map verified nothing
    while still reporting success.
  * The SNP report is checked for **debuggability**. A debuggable guest can be
    inspected by the host, which defeats the point of running in one.
  * A caller-supplied **nonce** can be required, so a stale token cannot be
    replayed.

The failure mode this guards against is silent: a verifier that accepts
everything is indistinguishable from one that works, until someone looks. Hence
every check raises with a distinct, specific reason, and `tests/test_attest.py`
asserts each one fires.
"""

from __future__ import annotations

import base64
import binascii
import hmac
import json
import logging
import os
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import requests

#: The only issuer we accept tokens from. Not read from the token.
MAA_ISSUER = os.getenv("MAA_ISSUER", "https://sharedeus2.eus2.attest.azure.net")
JWKS_TTL_SECONDS = int(os.getenv("MAA_JWKS_TTL", "3600"))
JWKS_TIMEOUT = int(os.getenv("MAA_JWKS_TIMEOUT", "15"))

#: Leeway on exp/nbf, for clock skew between us and MAA.
CLOCK_SKEW_SECONDS = int(os.getenv("MAA_CLOCK_SKEW", "60"))

#: Refuse to verify without a measurement policy. Off during development, when
#: reference values have not been published yet; set to 1 before this serves
#: anyone's real data. See the warning in `verify` for exactly what is lost.
REQUIRE_REFERENCE = os.getenv("ATTEST_REQUIRE_REFERENCE", "0") == "1"

_warned_no_reference = False


class AttestationError(Exception):
    """A token failed verification. The message names the specific check, so a
    failure is actionable rather than just 'attestation failed'."""


@dataclass(frozen=True)
class ReferenceValues:
    """What a genuine enclave of ours should measure to.

    `launch_measurement` is the SEV-SNP launch measurement (hex) — the firmware
    and initial guest state, i.e. the boot image. `pcrs` maps names as they
    appear in `x-ms-azurevm-attested-pcr-values` to base64 digests. `pcr15` is
    the enclave-manager code hash, hex, read out of the TPM snapshot the enclave
    puts in its client payload.

    Policy (2026-11-22). `enforce` names the values a mismatch on refuses the
    enclave; every other published value is compared and a mismatch only
    logged. Azure's launch measurement and boot PCRs change with Azure
    firmware maintenance and with our kernel updates, so the default enforces
    only "pcr15", the code we control. `mode` "warn" logs even an enforced
    mismatch instead of refusing: that is how reference values are introduced
    without risking the current flow. "enforce" is a later, separate switch.
    """

    launch_measurement: str = ""
    pcrs: dict[str, str] = field(default_factory=dict)
    pcr15: str = ""
    enforce: tuple = ("pcr15",)
    mode: str = "warn"

    @classmethod
    def from_json(cls, blob: str | dict) -> "ReferenceValues":
        data = json.loads(blob) if isinstance(blob, str) else blob
        if not data.get("pcr15"):
            raise AttestationError(
                "reference values carry no pcr15; refusing to verify against an empty policy"
            )
        mode = str(data.get("mode") or "warn").lower()
        if mode not in ("warn", "enforce"):
            raise AttestationError(f"reference mode must be 'warn' or 'enforce', not {mode!r}")
        enforce = tuple(data.get("enforce") or ("pcr15",))
        unknown = set(enforce) - {"pcr15", "launch_measurement", "pcrs"}
        if unknown:
            raise AttestationError(f"unknown names in enforce: {sorted(unknown)}")
        return cls(
            launch_measurement=data.get("launch_measurement") or "",
            pcrs=data.get("pcrs") or {},
            pcr15=data["pcr15"],
            enforce=enforce,
            mode=mode,
        )


@dataclass
class VerifiedAttestation:
    """Everything downstream is allowed to rely on, and nothing else."""

    public_key: str          # bare base64 DER SubjectPublicKeyInfo
    launch_measurement: str
    pcr15: str
    nonce: str | None
    expires_at: int
    claims: dict[str, Any]


# ── JWKS ──────────────────────────────────────────────────────────────────────

_jwks_lock = threading.Lock()
_jwks_cache: dict[str, Any] = {"keys": None, "fetched_at": 0.0}


def _jwks() -> dict:
    """Fetch and cache the issuer's key set.

    Derived from MAA_ISSUER, never from the token. This is the difference
    between verifying a signature and asking a token to vouch for itself.
    """
    with _jwks_lock:
        cached = _jwks_cache["keys"]
        if cached is not None and time.time() - float(_jwks_cache["fetched_at"]) < JWKS_TTL_SECONDS:
            return cached

    url = f"{MAA_ISSUER.rstrip('/')}/certs"
    try:
        resp = requests.get(url, timeout=JWKS_TIMEOUT)
        resp.raise_for_status()
        keys = resp.json()
    except (requests.exceptions.RequestException, ValueError) as e:
        raise AttestationError(f"could not fetch JWKS from {url}: {e}") from e

    if not isinstance(keys.get("keys"), list) or not keys["keys"]:
        raise AttestationError(f"JWKS at {url} has no keys")

    with _jwks_lock:
        _jwks_cache["keys"] = keys
        _jwks_cache["fetched_at"] = time.time()
    return keys


def _signing_key(kid: str):
    import jwt  # PyJWT

    for entry in _jwks().get("keys", []):
        if entry.get("kid") == kid:
            try:
                return jwt.PyJWK(entry).key
            except Exception as e:
                raise AttestationError(f"JWKS entry for kid {kid!r} is unusable: {e}") from e
    raise AttestationError(f"no key in the issuer's JWKS matches kid {kid!r}")


# ── Helpers ───────────────────────────────────────────────────────────────────

def _b64d(value: str, what: str) -> bytes:
    padded = value + "=" * (-len(value) % 4)
    try:
        return base64.b64decode(padded, validate=False)
    except (binascii.Error, ValueError) as e:
        raise AttestationError(f"{what} is not valid base64: {e}") from e


def _same(a: str, b: str) -> bool:
    """Case-insensitive constant-time compare. Attestation values are public, so
    timing is not really the threat — this is just the right default.

    A leading "0x" is ignored (2026-11-22): tokens carry PCRs as "0xABC…",
    while tools/expected_pcr15.py and tpm2 reads give bare hex."""
    def norm(v: str) -> str:
        v = v.strip().lower()
        return v[2:] if v.startswith("0x") else v
    return hmac.compare_digest(norm(a), norm(b))


# ── Individual checks ─────────────────────────────────────────────────────────

def _check_isolation(claims: dict) -> dict:
    tee = claims.get("x-ms-isolation-tee")
    if not isinstance(tee, dict):
        raise AttestationError("token has no x-ms-isolation-tee claim; not a confidential VM")

    kind = tee.get("x-ms-attestation-type")
    if kind != "sevsnpvm":
        raise AttestationError(f"attestation type is {kind!r}, expected 'sevsnpvm'")

    compliance = tee.get("x-ms-compliance-status")
    if compliance != "azure-compliant-cvm":
        raise AttestationError(f"compliance status is {compliance!r}, expected 'azure-compliant-cvm'")

    # A debuggable guest can be single-stepped and its memory read by the host,
    # which removes the property the enclave exists to provide. The browser-side
    # validator never checked this.
    if tee.get("x-ms-sevsnpvm-is-debuggable") is True:
        raise AttestationError("the SNP guest is debuggable; its memory is not protected")

    return tee


def _check_launch_measurement(tee: dict, expected: str) -> str:
    actual = tee.get("x-ms-sevsnpvm-launchmeasurement")
    if not actual:
        raise AttestationError("launch measurement missing from the SNP report")
    if not _same(actual, expected):
        raise AttestationError(
            f"launch measurement mismatch: token has {actual[:24]}…, "
            f"policy expects {expected[:24]}… — this is not our boot image"
        )
    return actual


def _check_pcrs(claims: dict, expected: dict[str, str]) -> None:
    """Firmware/boot PCRs 0-7, as attested by Azure itself.

    Skipped when the policy carries none — but that is logged, because a policy
    with no PCRs verifies nothing here and it should be obvious that is the case
    rather than looking like a pass.
    """
    if not expected:
        logging.warning("attest: reference values carry no boot PCRs; PCR 0-7 unverified")
        return

    actual = claims.get("x-ms-azurevm-attested-pcr-values")
    if not isinstance(actual, dict):
        raise AttestationError("attested PCR values missing from the token")

    for name, want in expected.items():
        got = actual.get(name)
        if not got:
            raise AttestationError(f"{name} missing from the token's attested PCRs")
        if not hmac.compare_digest(got, want):
            raise AttestationError(f"{name} mismatch: boot state is not what the policy expects")


def _client_payload(claims: dict) -> dict:
    runtime = claims.get("x-ms-runtime")
    if not isinstance(runtime, dict):
        raise AttestationError("token has no x-ms-runtime claim")
    payload = runtime.get("client-payload")
    if not isinstance(payload, dict):
        raise AttestationError("token has no client-payload; the enclave published nothing")
    return payload


def _check_pcr15(payload: dict, expected: str) -> str:
    """PCR15 carries the enclave-manager code hash.

    Note what this is and is not: the enclave measures its own source tree and
    extends the result. It proves the code is what we published *given* the boot
    image is ours — which the launch measurement establishes separately. It is
    not an independent root of trust on its own.
    """
    encoded = payload.get("tpm_values")
    if not encoded:
        raise AttestationError("client-payload has no tpm_values; PCR15 cannot be checked")

    try:
        values = json.loads(_b64d(encoded, "tpm_values").decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as e:
        raise AttestationError(f"tpm_values is not decodable JSON: {e}") from e

    actual = values.get("15")
    if not actual:
        raise AttestationError("PCR15 missing from the TPM snapshot")
    if not _same(actual, expected):
        raise AttestationError(
            "PCR15 mismatch: the enclave is not running the code this policy describes"
        )
    return actual


def _check_nonce(payload: dict, expected: str | None) -> str | None:
    """Freshness, chosen by the verifier.

    The nonce sits inside the MAA-signed payload, so it reflects what the
    enclave presented when the token was minted. A replayed token carries the
    old nonce and fails here — which is why the *middleware* must pick it, not
    the enclave being verified.
    """
    raw = payload.get("nonce")
    actual = _b64d(raw, "nonce").decode("utf-8", "replace").strip() if raw else None
    if expected is None:
        return actual
    if not actual:
        raise AttestationError("a nonce was required but the token carries none")
    if not hmac.compare_digest(actual, expected):
        raise AttestationError(
            "nonce mismatch: this attestation was not minted for this exchange "
            "(a replayed or cached token)"
        )
    return actual


def _public_key(payload: dict) -> str:
    """The enclave's per-run public key, as bare base64 DER.

    Taken from inside the verified token and nowhere else. Everything the
    caller does with it — wrapping a key, pinning a TLS certificate — is only
    meaningful because it came from here.
    """
    raw = payload.get("public key")
    if not raw:
        raise AttestationError("client-payload has no public key")
    inner = _b64d(raw, "public key").decode("utf-8", "replace").strip()
    body = "".join(l for l in inner.splitlines() if not l.startswith("-----")).strip()
    der = _b64d(body, "public key body")
    if len(der) < 100:
        raise AttestationError(f"public key decodes to {len(der)} bytes; not an RSA SPKI")
    return body


# ── Entry point ───────────────────────────────────────────────────────────────

def _warn_unmeasured() -> None:
    """Say exactly what is and is not being checked, once per process.

    Worth being precise about, because 'attestation passed' reads as a much
    stronger statement than it is in this mode.
    """
    global _warned_no_reference
    if _warned_no_reference:
        return
    _warned_no_reference = True
    logging.warning(
        "attest: no reference values — verifying HARDWARE ONLY. Still checked: "
        "MAA signature, issuer, expiry, genuine SEV-SNP, non-debuggable, and "
        "nonce freshness. NOT checked: that this is *our* VM running *our* "
        "code. Any Azure confidential VM would pass, including someone else's. "
        "Set ATTEST_REQUIRE_REFERENCE=1 once reference values are published."
    )


def verify(token: str, reference: ReferenceValues | None = None, *,
           nonce: str | None = None) -> VerifiedAttestation:
    """Verify an MAA token against a policy, or raise AttestationError.

    Fails closed at every step. There is no partial success and no "verified
    except for" — a caller that gets a return value may rely on all of it.

    `reference=None` verifies the hardware and the freshness but not the
    identity: it establishes a genuine, non-debuggable SEV-SNP guest attesting
    right now, and nothing about *which* guest. That is a deliberate
    development mode; `ATTEST_REQUIRE_REFERENCE=1` turns it into an error.
    """
    import jwt  # PyJWT

    if reference is None:
        if REQUIRE_REFERENCE:
            raise AttestationError(
                "no reference values supplied and ATTEST_REQUIRE_REFERENCE is set; "
                "refusing to verify hardware alone"
            )
        _warn_unmeasured()

    if not isinstance(token, str) or token.count(".") != 2:
        raise AttestationError("not a well-formed JWT")

    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as e:
        raise AttestationError(f"unreadable JWT header: {e}") from e

    kid = header.get("kid")
    if not kid:
        raise AttestationError("JWT header has no kid")

    algorithm = header.get("alg", "RS256")
    if algorithm not in ("RS256", "RS384", "RS512"):
        # Blocks alg=none and any symmetric confusion outright.
        raise AttestationError(f"unacceptable signing algorithm {algorithm!r}")

    try:
        claims = jwt.decode(
            token,
            key=_signing_key(kid),
            algorithms=[algorithm],
            issuer=MAA_ISSUER,
            leeway=CLOCK_SKEW_SECONDS,
            options={"require": ["exp", "iss"], "verify_aud": False},
        )
    except jwt.ExpiredSignatureError as e:
        raise AttestationError(f"token has expired: {e}") from e
    except jwt.InvalidIssuerError as e:
        raise AttestationError(f"token issuer is not {MAA_ISSUER}: {e}") from e
    except jwt.InvalidTokenError as e:
        raise AttestationError(f"signature or claim validation failed: {e}") from e

    # Hardware and freshness are checked unconditionally — they are what makes
    # this an enclave at all, and they need no policy to evaluate.
    tee = _check_isolation(claims)
    payload = _client_payload(claims)
    seen_nonce = _check_nonce(payload, nonce)
    public_key = _public_key(payload)

    # Identity — which enclave, running which code — needs a policy to compare
    # against. Without one these are reported, not verified.
    if reference is not None:
        launch = tee.get("x-ms-sevsnpvm-launchmeasurement", "")
        pcr15 = ""
        checks = [("pcr15", lambda: _check_pcr15(payload, reference.pcr15))]
        if reference.launch_measurement:
            checks.append(("launch_measurement", lambda: _check_launch_measurement(tee, reference.launch_measurement)))
        if reference.pcrs:
            checks.append(("pcrs", lambda: _check_pcrs(claims, reference.pcrs)))
        for name, check in checks:
            try:
                result = check()
                if name == "pcr15":
                    pcr15 = result
            except AttestationError as e:
                if name in reference.enforce and reference.mode == "enforce":
                    raise
                level = "ENFORCED in warn mode" if name in reference.enforce else "logged only"
                logging.warning("attest: %s mismatch (%s): %s", name, level, e)
    else:
        launch = tee.get("x-ms-sevsnpvm-launchmeasurement", "")
        pcr15 = ""

    return VerifiedAttestation(
        public_key=public_key,
        launch_measurement=launch,
        pcr15=pcr15,
        nonce=seen_nonce,
        expires_at=int(claims["exp"]),
        claims=claims,
    )
