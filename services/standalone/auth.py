"""Local accounts for the single-server setup.

Takes the place of services/middleware/auth.py: the reused job and assistant
routes call `current_sub()` and get a verified name, never a value the caller
typed. Accounts live in <DATA_ROOT>/users.json (scrypt hashes, managed with
manage.py) and sessions are HS256 tokens signed with <DATA_ROOT>/session.key.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import threading
import time

import jwt
from flask import request

DATA_ROOT = os.getenv("DATA_ROOT", "/var/lib/anamika")
TOKEN_HOURS = float(os.getenv("SESSION_HOURS", "10"))
ISSUER = "anamika-standalone"
#: Failed sign-ins allowed per account in the window, then a wait.
MAX_FAILURES, WINDOW_S = 8, 300

_lock = threading.Lock()
_failures: dict[str, list[float]] = {}


def _users_path() -> str:
    return os.path.join(DATA_ROOT, "users.json")


def load_users() -> dict:
    try:
        with open(_users_path(), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def save_users(users: dict) -> None:
    tmp = _users_path() + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(users, f, indent=1)
    os.replace(tmp, _users_path())


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024 * 1024, dklen=32)
    return base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


_DUMMY = hash_password("no such account")


def _matches(password: str, stored: str) -> bool:
    salt = base64.b64decode(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


def session_key() -> bytes:
    path = os.path.join(DATA_ROOT, "session.key")
    try:
        with open(path, "rb") as f:
            return f.read()
    except FileNotFoundError:
        key = os.urandom(32)
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            return session_key()
        with os.fdopen(fd, "wb") as f:
            f.write(key)
        return key


def too_many_failures(username: str) -> bool:
    now = time.time()
    with _lock:
        recent = [t for t in _failures.get(username, []) if now - t < WINDOW_S]
        _failures[username] = recent
        return len(recent) >= MAX_FAILURES


def sign_in(username: str, password: str) -> str | None:
    """A session token, or None. An unknown account costs the same time as a wrong password."""
    stored = load_users().get(username)
    ok = _matches(password, stored["password"] if stored else _DUMMY) and stored is not None
    if not ok:
        with _lock:
            _failures.setdefault(username, []).append(time.time())
        logging.warning("sign-in refused")
        return None
    with _lock:
        _failures.pop(username, None)
    now = int(time.time())
    return jwt.encode({"iss": ISSUER, "sub": username, "preferred_username": username,
                       "iat": now, "exp": now + int(TOKEN_HOURS * 3600)}, session_key(), algorithm="HS256")


def claims() -> dict | None:
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    try:
        payload = jwt.decode(header[7:].strip(), session_key(), algorithms=["HS256"], issuer=ISSUER,
                             options={"require": ["exp", "sub"]})
    except jwt.InvalidTokenError:
        return None
    # A removed account stops working at once, not when its token expires.
    return payload if payload["sub"] in load_users() else None


def current_sub() -> str | None:
    payload = claims()
    return payload["sub"] if payload else None


def describe_mode() -> str:
    return "local accounts"
