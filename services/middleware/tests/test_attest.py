"""Tests for the MAA attestation verifier.

The important assertions here are the negative ones. A verifier that accepts
everything passes a happy-path test just as cleanly as one that works, and the
difference only shows up when someone presents a bad token — so every check in
attest.py gets a test that proves it actually fires, with the right reason.

Tokens are signed with a locally generated RSA key and a stub JWKS, so this runs
with no network and no Azure. The claim structure is copied from a real token
captured from kanon-tee-1.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import jwt as pyjwt  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: E402

import attest  # noqa: E402

KID = "test-signing-key"

# A real RSA-2048 SPKI, base64 DER, as the enclave publishes it.
_ENCLAVE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ENCLAVE_PUBLIC_B64 = base64.b64encode(
    _ENCLAVE_KEY.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
).decode()

LAUNCH = "b2b53ada66639958b707804dade56a9336a6bbd51e625ba93002ce8614482c198245c6d012196aa845353fe259fd0a34"
PCR15 = "0x69F7366081C66CFFA9E1AD8F242EF7F22B2B4ED928D5EB6945FD12D31FFA61C4"
BOOT_PCRS = {"pcr0": "Nyvz+Q0NFA5YioAl4S1BKSI79JqTS1VHRLjnTrH3iMts="}

# Fully enforced, so the rejection tests below exercise every check. (Since
# 2026-11-22 a reference states what it enforces; production enforces "pcr15"
# only and starts in "warn" mode, see TestPolicy.)
REFERENCE = attest.ReferenceValues(
    launch_measurement=LAUNCH, pcrs=BOOT_PCRS, pcr15=PCR15,
    enforce=("pcr15", "launch_measurement", "pcrs"), mode="enforce",
)


def b64(value: str) -> str:
    return base64.b64encode(value.encode()).decode()


def claims(*, launch=LAUNCH, pcr15=PCR15, nonce="nonce-abc", public_key=ENCLAVE_PUBLIC_B64,
           attestation_type="sevsnpvm", compliance="azure-compliant-cvm",
           debuggable=False, boot_pcrs=None, exp_delta=3600,
           drop_isolation=False, drop_client_payload=False,
           drop_tpm_values=False) -> dict:
    """A claim set shaped like a real MAA token, with knobs for each failure."""
    payload = {}
    if not drop_client_payload:
        inner = {"public key": b64(public_key)}
        if nonce is not None:
            inner["nonce"] = b64(nonce)
        if not drop_tpm_values:
            inner["tpm_values"] = b64(json.dumps({"0": "0x00", "15": pcr15}))
        payload["client-payload"] = inner

    body = {
        "iss": attest.MAA_ISSUER,
        "iat": int(time.time()) - 10,
        "nbf": int(time.time()) - 10,
        "exp": int(time.time()) + exp_delta,
        "x-ms-attestation-type": "azurevm",
        "x-ms-azurevm-attested-pcr-values": BOOT_PCRS if boot_pcrs is None else boot_pcrs,
        "x-ms-runtime": payload,
    }
    if not drop_isolation:
        body["x-ms-isolation-tee"] = {
            "x-ms-attestation-type": attestation_type,
            "x-ms-compliance-status": compliance,
            "x-ms-sevsnpvm-launchmeasurement": launch,
            "x-ms-sevsnpvm-is-debuggable": debuggable,
        }
    return body


class AttestTestCase(unittest.TestCase):
    """Signs tokens with a local key and serves a matching stub JWKS."""

    @classmethod
    def setUpClass(cls):
        cls.signing_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.pem = cls.signing_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        cls.public = cls.signing_key.public_key()

    def setUp(self):
        attest._jwks_cache.update({"keys": None, "fetched_at": 0.0})
        patcher = mock.patch.object(attest, "_signing_key", self._key_for)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _key_for(self, kid):
        if kid != KID:
            raise attest.AttestationError(f"no key in the issuer's JWKS matches kid {kid!r}")
        return self.public

    def token(self, body: dict, *, kid: str = KID, alg: str = "RS256", key=None) -> str:
        return pyjwt.encode(body, key or self.pem, algorithm=alg, headers={"kid": kid})

    def assert_rejected(self, body_or_token, contains: str, *, nonce="nonce-abc", **kw):
        token = body_or_token if isinstance(body_or_token, str) else self.token(body_or_token)
        with self.assertRaises(attest.AttestationError) as ctx:
            attest.verify(token, kw.pop("reference", REFERENCE), nonce=nonce)
        self.assertIn(contains, str(ctx.exception).lower(),
                      f"wrong rejection reason: {ctx.exception}")


class TestHappyPath(AttestTestCase):
    def test_a_genuine_token_verifies(self):
        result = attest.verify(self.token(claims()), REFERENCE, nonce="nonce-abc")
        self.assertEqual(result.public_key, ENCLAVE_PUBLIC_B64)
        self.assertEqual(result.launch_measurement, LAUNCH)
        self.assertEqual(result.nonce, "nonce-abc")
        self.assertGreater(result.expires_at, time.time())

    def test_nonce_is_optional_when_not_required(self):
        result = attest.verify(self.token(claims()), REFERENCE, nonce=None)
        self.assertEqual(result.nonce, "nonce-abc")


class TestSignature(AttestTestCase):
    def test_wrong_signing_key_is_rejected(self):
        other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = other.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        self.assert_rejected(self.token(claims(), key=pem), "signature")

    def test_unknown_kid_is_rejected(self):
        self.assert_rejected(self.token(claims(), kid="not-a-real-kid"), "kid")

    def test_alg_none_is_rejected(self):
        """The classic JWT forgery. Must die on the algorithm allowlist before
        any signature work happens."""
        forged = pyjwt.encode(claims(), key=None, algorithm="none",
                              headers={"kid": KID, "alg": "none"})
        self.assert_rejected(forged, "algorithm")

    def test_expired_token_is_rejected(self):
        self.assert_rejected(claims(exp_delta=-7200), "expired")

    def test_wrong_issuer_is_rejected(self):
        body = claims()
        body["iss"] = "https://attacker.example.com"
        self.assert_rejected(body, "issuer")

    def test_malformed_token_is_rejected(self):
        self.assert_rejected("not.a.jwt.at.all", "well-formed")

    def test_jku_in_header_is_never_followed(self):
        """A token naming its own key set is circular. The header is allowed to
        carry jku; we must simply never look at it."""
        token = pyjwt.encode(claims(), self.pem, algorithm="RS256",
                             headers={"kid": KID, "jku": "https://attacker.example.com/certs"})
        with mock.patch.object(attest, "requests") as net:
            attest.verify(token, REFERENCE, nonce="nonce-abc")
        net.get.assert_not_called()


class TestHardwarePolicy(AttestTestCase):
    def test_non_snp_attestation_is_rejected(self):
        self.assert_rejected(claims(attestation_type="tpm"), "sevsnpvm")

    def test_missing_isolation_claim_is_rejected(self):
        self.assert_rejected(claims(drop_isolation=True), "confidential vm")

    def test_non_compliant_cvm_is_rejected(self):
        self.assert_rejected(claims(compliance="unknown"), "compliance")

    def test_debuggable_guest_is_rejected(self):
        """A debuggable SNP guest can be inspected by the host, which removes
        the property the enclave exists to provide. The browser-side validator
        this replaces never checked it."""
        self.assert_rejected(claims(debuggable=True), "debuggable")

    def test_launch_measurement_mismatch_is_rejected(self):
        self.assert_rejected(claims(launch="00" * 48), "launch measurement")

    def test_boot_pcr_mismatch_is_rejected(self):
        self.assert_rejected(claims(boot_pcrs={"pcr0": "AAAA"}), "pcr0")

    def test_missing_boot_pcr_is_rejected(self):
        self.assert_rejected(claims(boot_pcrs={}), "missing")


class TestCodeIdentity(AttestTestCase):
    def test_pcr15_mismatch_is_rejected(self):
        """Different enclave-manager code — the check that stops a modified
        enclave receiving a data key."""
        self.assert_rejected(claims(pcr15="0x" + "FF" * 32), "pcr15")

    def test_missing_tpm_values_is_rejected(self):
        self.assert_rejected(claims(drop_tpm_values=True), "tpm_values")

    def test_pcr15_comparison_ignores_a_0x_prefix(self):
        bare = PCR15[2:] if PCR15.lower().startswith("0x") else PCR15
        ref = attest.ReferenceValues(pcr15=bare.lower(), mode="enforce")
        attest.verify(self.token(claims(pcr15="0x" + bare.upper())), ref, nonce="nonce-abc")

    def test_pcr15_comparison_is_case_insensitive(self):
        body = claims(pcr15=PCR15.lower())
        attest.verify(self.token(body), REFERENCE, nonce="nonce-abc")


class TestPolicy(AttestTestCase):
    """2026-11-22: what a reference enforces, and warn mode."""

    def test_warn_mode_logs_a_code_mismatch_and_still_verifies(self):
        ref = attest.ReferenceValues(launch_measurement=LAUNCH, pcrs=BOOT_PCRS, pcr15=PCR15)  # defaults: warn
        with self.assertLogs(level="WARNING") as logs:
            attest.verify(self.token(claims(pcr15="0x" + "FF" * 32)), ref, nonce="nonce-abc")
        self.assertTrue(any("pcr15 mismatch" in line for line in logs.output))

    def test_enforce_mode_refuses_a_code_mismatch(self):
        ref = attest.ReferenceValues(pcr15=PCR15, mode="enforce")
        with self.assertRaises(attest.AttestationError):
            attest.verify(self.token(claims(pcr15="0x" + "FF" * 32)), ref, nonce="nonce-abc")

    def test_platform_values_are_only_logged_unless_named(self):
        ref = attest.ReferenceValues(launch_measurement="00" * 48, pcrs={"pcr0": "AAAA"}, pcr15=PCR15, mode="enforce")
        with self.assertLogs(level="WARNING") as logs:
            attest.verify(self.token(claims()), ref, nonce="nonce-abc")
        self.assertTrue(any("launch_measurement mismatch (logged only)" in line for line in logs.output))

    def test_hardware_and_freshness_are_checked_in_every_mode(self):
        ref = attest.ReferenceValues(pcr15=PCR15)  # warn
        with self.assertRaises(attest.AttestationError):
            attest.verify(self.token(claims()), ref, nonce="a-different-nonce")


class TestFreshness(AttestTestCase):
    def test_replayed_nonce_is_rejected(self):
        """A token minted for an earlier exchange. This is why the middleware
        picks the nonce rather than the enclave being verified."""
        self.assert_rejected(claims(nonce="an-older-nonce"), "nonce mismatch")

    def test_absent_nonce_is_rejected_when_required(self):
        self.assert_rejected(claims(nonce=None), "required")


class TestPublicKey(AttestTestCase):
    def test_missing_public_key_is_rejected(self):
        body = claims()
        del body["x-ms-runtime"]["client-payload"]["public key"]
        self.assert_rejected(body, "public key")

    def test_missing_client_payload_is_rejected(self):
        self.assert_rejected(claims(drop_client_payload=True), "client-payload")

    def test_garbage_public_key_is_rejected(self):
        self.assert_rejected(claims(public_key="dG9vLXNob3J0"), "spki")

    def test_pem_armour_is_tolerated(self):
        """The enclave writes bare base64, but a PEM-armoured key must
        fingerprint identically — both forms circulate."""
        armoured = ("-----BEGIN PUBLIC KEY-----\n"
                    + "\n".join(ENCLAVE_PUBLIC_B64[i:i + 64]
                                for i in range(0, len(ENCLAVE_PUBLIC_B64), 64))
                    + "\n-----END PUBLIC KEY-----\n")
        result = attest.verify(self.token(claims(public_key=armoured)),
                               REFERENCE, nonce="nonce-abc")
        self.assertEqual(result.public_key, ENCLAVE_PUBLIC_B64)


class TestReferenceValues(unittest.TestCase):
    def test_incomplete_policy_is_refused(self):
        """An empty or partial policy must not load. The validator this replaces
        iterated over expected PCRs, so an empty map verified nothing while
        still reporting success."""
        # pcr15 (the code we control) is required; Azure's launch measurement
        # is optional since 2026-11-22, because it is logged, not enforced.
        for blob in ({}, {"launch_measurement": LAUNCH}, {"pcr15": PCR15, "mode": "loose"},
                     {"pcr15": PCR15, "enforce": ["kernel"]}):
            with self.assertRaises(attest.AttestationError):
                attest.ReferenceValues.from_json(blob)
        ref = attest.ReferenceValues.from_json({"pcr15": PCR15})
        self.assertEqual((ref.mode, ref.enforce), ("warn", ("pcr15",)))

    def test_a_complete_policy_loads(self):
        ref = attest.ReferenceValues.from_json(
            json.dumps({"launch_measurement": LAUNCH, "pcrs": BOOT_PCRS, "pcr15": PCR15})
        )
        self.assertEqual(ref.launch_measurement, LAUNCH)
        self.assertEqual(ref.pcr15, PCR15)

    def test_policy_without_boot_pcrs_loads_but_warns(self):
        """Allowed, because boot PCRs are Azure-attested and partly redundant
        with the launch measurement — but it must be visible in the log that
        PCR 0-7 went unchecked."""
        ref = attest.ReferenceValues.from_json(
            {"launch_measurement": LAUNCH, "pcr15": PCR15}
        )
        self.assertEqual(ref.pcrs, {})
        with self.assertLogs(level="WARNING") as logged:
            attest._check_pcrs({}, ref.pcrs)
        self.assertIn("unverified", " ".join(logged.output))


if __name__ == "__main__":
    unittest.main(verbosity=2)
