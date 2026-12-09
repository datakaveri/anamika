"""Caller identity.

Two verifiers behind one interface. Which one runs is decided by
`JWT_VERIFY=1`, so turning on real verification is a config change and a
dependency, not a refactor of every route.

    UnverifiedDecoder  — base64-decodes the payload and trusts `sub`.
    KeycloakVerifier   — checks signature, issuer, audience and expiry.

**The unverified decoder is not authentication.** Anyone can mint a token that
satisfies it, so job ownership under it is a per-user namespace, not a security
boundary — it stops users tripping over each other, not an attacker reading
another user's job. That is a deliberate, temporary state; it must not survive
into multi-tenant production. Every call site is already written against the
verified contract, so the switch costs nothing once the Keycloak issuer is
known.

Discovery note: the Keycloak instance is on the auth VM at :8080 (see the
`KeycloakPort` NSG rule); `auth.p3dx.iudx.org.in` serves the SPA and answers
every `.well-known` path with index.html, so it cannot be used for discovery.
The realm name still needs confirming — realm `p3dx` returns "Realm does not
exist".
"""

from __future__ import annotations

import base64
import binascii
import json
import logging
import os
import threading
import time

import requests
from flask import request

VERIFY = os.getenv("JWT_VERIFY", "0") == "1"
ISSUER = os.getenv("KEYCLOAK_ISSUER", "")
AUDIENCE = os.getenv("KEYCLOAK_AUDIENCE") or None
JWKS_TTL_SECONDS = int(os.getenv("JWKS_CACHE_TTL", "3600"))


class AuthError(RuntimeError):
    pass


def _bearer() -> str | None:
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header[7:].strip()
    return token or None


# ── Unverified path (current default) ─────────────────────────────────────────

def _decode_unverified(token: str) -> dict:
    try:
        payload_b64 = token.split(".")[1]
        payload_b64 += "=" * (-len(payload_b64) % 4)
        return json.loads(base64.urlsafe_b64decode(payload_b64))
    except (IndexError, ValueError, binascii.Error) as e:
        raise AuthError(f"malformed token: {e}") from e


# ── Verified path ─────────────────────────────────────────────────────────────

_jwks_lock = threading.Lock()
_jwks_cache: dict[str, object] = {"keys": None, "fetched_at": 0.0}


def _jwks() -> dict:
    """Fetch and cache the realm's JWKS.

    The JWKS URL is derived from the configured issuer, never from the token's
    own `jku` header. A token that names its own key set can be signed by
    anything — the UI has this exact bug today and it is on the fix list.
    """
    with _jwks_lock:
        keys = _jwks_cache["keys"]
        if keys is not None and time.time() - float(_jwks_cache["fetched_at"]) < JWKS_TTL_SECONDS:
            return keys  # type: ignore[return-value]
        url = f"{ISSUER.rstrip('/')}/protocol/openid-connect/certs"
        try:
            resp = requests.get(url, timeout=10)
            resp.raise_for_status()
            keys = resp.json()
        except (requests.exceptions.RequestException, ValueError) as e:
            raise AuthError(f"could not fetch JWKS from {url}: {e}") from e
        _jwks_cache["keys"] = keys
        _jwks_cache["fetched_at"] = time.time()
        return keys  # type: ignore[return-value]


def _decode_verified(token: str) -> dict:
    try:
        import jwt  # PyJWT
    except ImportError as e:  # pragma: no cover - configuration error
        raise AuthError("JWT_VERIFY=1 but PyJWT is not installed") from e

    if not ISSUER:
        raise AuthError("JWT_VERIFY=1 but KEYCLOAK_ISSUER is unset")

    header = jwt.get_unverified_header(token)
    kid = header.get("kid")
    key = next((k for k in _jwks().get("keys", []) if k.get("kid") == kid), None)
    if key is None:
        raise AuthError(f"no JWKS key matches kid {kid!r}")

    try:
        return jwt.decode(
            token,
            key=jwt.PyJWK(key).key,
            algorithms=[key.get("alg", "RS256")],
            issuer=ISSUER,
            audience=AUDIENCE,
            # Without an audience configured there is nothing to check it
            # against; everything else stays on.
            options={"verify_aud": AUDIENCE is not None, "require": ["exp", "sub"]},
        )
    except jwt.InvalidTokenError as e:
        raise AuthError(f"token rejected: {e}") from e


# ── Public interface ──────────────────────────────────────────────────────────

def claims() -> dict | None:
    """Claims of the caller's token, or None if absent/invalid."""
    token = _bearer()
    if token is None:
        return None
    try:
        return _decode_verified(token) if VERIFY else _decode_unverified(token)
    except AuthError as e:
        logging.warning("auth: %s", e)
        return None


def current_sub() -> str | None:
    """Stable identifier for the caller — the value job ownership is keyed on."""
    payload = claims()
    if payload is None:
        return None
    return payload.get("sub") or payload.get("username") or payload.get("email")


def describe_mode() -> str:
    return "verified" if VERIFY else "UNVERIFIED (development only)"
