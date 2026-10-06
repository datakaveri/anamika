#!/usr/bin/env python3
"""
Keep an Anamika SSO session alive in a RAM-backed token file.

Mirrors utils/authRefresh.ts: POST {auth}/p3dx/sso/refresh {refresh_token},
store the returned access token and the rotated refresh token. It is the only
thing that refreshes, so batch processes reading the file never race each other
over Keycloak's refresh-token rotation.

    python3 scripts/anamika_token_keeper.py [--file /run/user/$UID/anamika_tokens.json]

The file holds {"access": ..., "refresh": ...}, mode 600, on tmpfs. It never
prints a token. It stops when a renewal fails terminally (400/401, as the UI
treats it) and deletes the file on exit.
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import time
from pathlib import Path

import requests

AUTH_BACKEND = "https://auth.p3dx.iudx.org.in"
RENEW_LEAD_S = 60  # authRefresh.ts RENEW_LEAD_MS
TRANSIENT_BACKOFF_S = [5, 15, 45]  # authRefresh.ts TRANSIENT_BACKOFF_MS

sys.path.insert(0, str(Path(__file__).resolve().parent))
from anamika_batch import decode_jwt_payload  # noqa: E402


def default_file() -> Path:
    return Path(f"/run/user/{os.getuid()}/anamika_tokens.json")


def write_tokens(path: Path, access: str, refresh: str) -> None:
    tmp = path.with_name(f".{path.name}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        json.dump({"access": access, "refresh": refresh}, fh)
    os.replace(tmp, path)


def exp_of(token: str) -> float:
    payload = decode_jwt_payload(token) or {}
    return float(payload.get("exp") or 0)


def refresh(refresh_token: str) -> tuple[str, str]:
    res = requests.post(f"{AUTH_BACKEND}/p3dx/sso/refresh", json={"refresh_token": refresh_token}, timeout=30)
    if res.status_code in (400, 401):
        raise PermissionError(f"refresh rejected (HTTP {res.status_code}) — the SSO session is over; sign in again")
    res.raise_for_status()
    body = res.json()
    access = body.get("access_token") or body.get("auth_access_token") or body.get("accessToken")
    if not isinstance(access, str) or not access:
        raise PermissionError("refresh response carried no access token")
    new_refresh = body.get("refresh_token") or body.get("refreshToken") or refresh_token
    return access, new_refresh


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", type=Path, default=default_file())
    args = ap.parse_args()
    path: Path = args.file
    os.chmod(path, 0o600)

    def cleanup(*_):
        path.unlink(missing_ok=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, cleanup)
    signal.signal(signal.SIGINT, cleanup)

    while True:
        tokens = json.loads(path.read_text())
        access, refresh_token = tokens["access"], tokens["refresh"]
        wait = exp_of(access) - RENEW_LEAD_S - time.time()
        if wait > 0:
            time.sleep(min(wait, 30))
            continue
        for attempt, backoff in enumerate([0] + TRANSIENT_BACKOFF_S):
            time.sleep(backoff)
            try:
                access, refresh_token = refresh(refresh_token)
                write_tokens(path, access, refresh_token)
                left = int(exp_of(refresh_token) - time.time()) if exp_of(refresh_token) else "?"
                print(f"{time.strftime('%H:%M:%S')} renewed; access valid {int(exp_of(access) - time.time())}s, "
                      f"refresh valid {left}s", flush=True)
                break
            except PermissionError as e:
                print(f"{time.strftime('%H:%M:%S')} STOPPED: {e}", flush=True)
                cleanup()
            except Exception as e:  # transient
                print(f"{time.strftime('%H:%M:%S')} renewal attempt {attempt + 1} failed: {type(e).__name__}", flush=True)
        else:
            print(f"{time.strftime('%H:%M:%S')} STOPPED: renewal kept failing", flush=True)
            cleanup()


if __name__ == "__main__":
    sys.exit(main())
