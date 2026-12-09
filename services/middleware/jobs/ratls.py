"""RA-TLS: a TLS channel that is only trusted because an attestation vouches for it.

The middleware deposits a plaintext data key into a processing enclave. Ordinary
TLS is not enough for that: it proves you are talking to *someone* holding a
private key for a certificate, not that the someone is an attested enclave. A CA
cannot help either — the enclave's key is generated per run inside the enclave
and no CA has ever seen it.

So the certificate is bound to the attestation instead. The enclave generates its
per-run keypair, serves TLS with a self-signed certificate for it, and publishes
the public half inside its MAA token. The middleware then:

    1. opens TLS and derives this connection's channel binding
    2. asks the enclave to attest with nonce = sha256(that binding)
    3. verifies the token   (signature, issuer, SNP, non-debuggable, PCR15)
    4. checks the nonce equals sha256 of *its own* binding
    5. checks the peer certificate's SPKI equals the key inside the token
    6. only then sends the key

**The ordering here is the whole design, and it is not the obvious one.** The
first version of this module took the attestation *before* connecting and then
compared a binding value carried inside it. That cannot work: the TLS exporter
does not exist until the handshake completes, so no token minted beforehand
could possibly contain it. The binding was structurally guaranteed to be absent,
which is the kind of check that looks rigorous and verifies nothing.

Deriving the nonce from the finished channel inverts it and gets both properties
from a single token. Step 5 is what makes it RA-TLS rather than TLS to whoever
answered the port. Step 4 closes the relay gap: an attacker who terminates TLS
himself and forwards a genuine enclave's attestation gets a token whose nonce
belongs to a different TLS session, and the comparison fails.

The cost is that the token must be minted per connection — an MAA round trip on
every dispatch, and it cannot be cached, because a cached token is by definition
one bound to someone else's channel.

Implementation note. The binding is RFC 9266 `tls-exporter`, not `tls-unique`:
TLS 1.3 removed tls-unique, and Python's stdlib `ssl` only offers that one. The
RFC 5705 exporter is reachable through pyOpenSSL's `export_keying_material`,
which is the reason for that dependency.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import select
import socket
import time

from OpenSSL import SSL, crypto

#: RFC 9266 label for the TLS exporter used as the channel binding.
EXPORTER_LABEL = b"EXPORTER-Channel-Binding"
EXPORTER_LENGTH = 32

CONNECT_TIMEOUT = int(os.getenv("RATLS_CONNECT_TIMEOUT", "30"))
IO_TIMEOUT = int(os.getenv("RATLS_IO_TIMEOUT", "60"))


class RaTlsError(RuntimeError):
    """The channel could not be established, or could not be tied to the
    attestation. Never retried against a fallback — there isn't one."""


def spki_b64(cert: crypto.X509) -> str:
    """Bare base64 DER SubjectPublicKeyInfo of a certificate's public key.

    The same normalisation the enclave uses when it publishes its key, so the
    two are directly comparable without parsing either as PEM.
    """
    der = crypto.dump_publickey(crypto.FILETYPE_ASN1, cert.get_pubkey())
    return base64.b64encode(der).decode()


def channel_binding(conn: SSL.Connection) -> str:
    """RFC 9266 tls-exporter value for this connection, base64.

    Both ends derive it from the finished TLS session, so it cannot be
    transplanted onto a different connection — which is exactly what a relay
    attack would need to do.
    """
    material = conn.export_keying_material(EXPORTER_LABEL, EXPORTER_LENGTH)
    return base64.b64encode(material).decode()


def binding_nonce(binding: str) -> str:
    """The attestation nonce for a channel: sha256 of its binding, hex.

    Hashed rather than sent raw so the value that ends up inside a signed token
    is a fixed size and reveals nothing about the session keys. Both ends
    compute it from their own view of the connection, so it never travels.
    """
    return hashlib.sha256(binding.encode()).hexdigest()


def _drive(operation, sock, timeout: float, what: str):
    """Run a pyOpenSSL operation to completion on a socket that has a timeout.

    A socket with a timeout is not in blocking mode as far as OpenSSL is
    concerned, so it signals WantRead/WantWrite instead of waiting. Calling
    do_handshake() or recv() once and treating that signal as a failure is the
    standard way to get an empty, baffling "handshake failed" — pump the
    operation with select() instead.
    """
    deadline = time.monotonic() + timeout
    while True:
        try:
            return operation()
        except SSL.WantReadError:
            ready = select.select([sock], [], [], max(0, deadline - time.monotonic()))[0]
        except SSL.WantWriteError:
            ready = select.select([], [sock], [], max(0, deadline - time.monotonic()))[1]
        if not ready:
            raise RaTlsError(f"{what} timed out after {timeout}s")


def _connect(host: str, port: int) -> SSL.Connection:
    # The certificate is self-signed by design and is verified against the
    # attestation, not a CA — so CA verification is deliberately off. That is
    # only safe because verify_peer_key() below is unconditional.
    context = SSL.Context(SSL.TLS_CLIENT_METHOD)
    context.set_verify(SSL.VERIFY_NONE, lambda *args: True)
    context.set_min_proto_version(SSL.TLS1_2_VERSION)

    raw = socket.create_connection((host, port), timeout=CONNECT_TIMEOUT)
    conn = SSL.Connection(context, raw)
    conn.set_connect_state()
    # SNI, so an enclave serving several names picks the right certificate.
    conn.set_tlsext_host_name(host.encode())
    try:
        _drive(conn.do_handshake, raw, CONNECT_TIMEOUT, f"TLS handshake with {host}:{port}")
    except SSL.Error as e:
        raw.close()
        detail = e.args[0] if e.args else "no detail from OpenSSL"
        raise RaTlsError(f"TLS handshake with {host}:{port} failed: {detail}") from e
    except Exception:
        raw.close()
        raise
    conn._ratls_socket = raw
    return conn


def verify_peer_key(conn: SSL.Connection, attested_public_key: str) -> None:
    """Bind the TLS peer to the attestation.

    Without this the connection is merely encrypted; with it, only the enclave
    that published this key inside a verified MAA token can complete it.
    """
    cert = conn.get_peer_certificate()
    if cert is None:
        raise RaTlsError("peer presented no certificate")

    presented = spki_b64(cert)
    expected = attested_public_key.strip()
    if presented != expected:
        raise RaTlsError(
            "the TLS certificate key is not the attested key — this is an "
            "encrypted channel to something other than the attested enclave"
        )


def open_channel(host: str, port: int) -> tuple[SSL.Connection, str]:
    """Open TLS to an enclave and derive this connection's channel binding.

    The connection is *not* trusted at this point — the certificate is
    self-signed by something that answered the port. `attest_channel` below is
    what turns it into a channel to a known enclave, and nothing may be sent
    until it has run.
    """
    conn = _connect(host, port)
    try:
        return conn, channel_binding(conn)
    except Exception:
        _close(conn)
        raise


def attest_channel(conn: SSL.Connection, host: str, binding: str, verify):
    """Make the enclave prove, over this channel, that it is this channel.

    `verify` is called as `verify(token, nonce=...)` and must be
    `attest.verify` or something with its contract: it checks the MAA signature
    against the pinned issuer, that the guest is genuine non-debuggable SEV-SNP,
    the code identity, and that the nonce is the one we demanded. It returns the
    verified attestation, whose `public_key` is the only key we will trust.

    Returns that verified attestation. Raises rather than returning a failure —
    there is no degraded mode in which a key still gets sent.
    """
    nonce = binding_nonce(binding)

    status, body = post_json(conn, host, "/enclave/attest", {"nonce": nonce})
    if status != 200:
        raise RaTlsError(f"enclave would not attest: HTTP {status}")
    try:
        token = json.loads(body)["maa_jwt"]
    except (ValueError, KeyError, TypeError) as e:
        raise RaTlsError(f"enclave's attestation response was unusable: {e}") from e

    try:
        # The nonce is checked *inside* verify, against the value we just
        # derived from this TLS session. That single comparison is what makes a
        # relayed or replayed token useless.
        verified = verify(token, nonce=nonce)
    except Exception as e:
        raise RaTlsError(f"enclave attestation rejected: {e}") from e

    # And this ties the verified identity to the transport. Without it the
    # attestation could be genuine and still describe a different machine than
    # the one holding the other end of this socket.
    verify_peer_key(conn, verified.public_key)
    return verified


def post_json(conn: SSL.Connection, host: str, path: str, body: dict) -> tuple[int, bytes]:
    """Minimal HTTP POST over an established RA-TLS connection.

    Hand-rolled rather than via `requests` because the connection must be the
    one whose binding was verified — handing the socket to a library that may
    pool, retry, or reconnect would silently break that tie.
    """
    payload = json.dumps(body).encode()
    # Keep-alive, and it is not an optimisation. A dispatch makes two requests —
    # attest, then deposit — and they MUST share one TLS connection, because the
    # channel binding that authenticates the second is derived from the session
    # the first was verified against. Sending `Connection: close` here would
    # tear that down between them and quietly reduce the deposit to an
    # unauthenticated request on a fresh channel.
    request = (
        f"POST {path} HTTP/1.1\r\n"
        f"Host: {host}\r\n"
        "Content-Type: application/json\r\n"
        f"Content-Length: {len(payload)}\r\n\r\n"
    ).encode() + payload

    sock = getattr(conn, "_ratls_socket", None)

    def read_more(buffer: bytes) -> bytes:
        try:
            data = _drive(lambda: conn.recv(8192), sock, IO_TIMEOUT, f"reading {path}")
        except SSL.ZeroReturnError:
            return b""
        except SSL.SysCallError:
            # Peer closed without a clean TLS shutdown. Whatever arrived is all
            # there is.
            return b""
        return data

    try:
        _drive(lambda: conn.sendall(request), sock, IO_TIMEOUT, f"POST {path}")

        raw = b""
        while b"\r\n\r\n" not in raw:
            data = read_more(raw)
            if not data:
                break
            raw += data
    except SSL.Error as e:
        raise RaTlsError(f"RA-TLS request to {path} failed: {e}") from e

    head, _, response_body = raw.partition(b"\r\n\r\n")
    try:
        status = int(head.split(b"\r\n", 1)[0].split(b" ")[1])
    except (IndexError, ValueError) as e:
        raise RaTlsError(f"unparseable HTTP response from {path}: {e}") from e

    # Read exactly as many body bytes as declared, rather than until the peer
    # closes. On a persistent connection there is no close to wait for, so
    # reading to EOF would block until the I/O timeout on every request.
    length = 0
    for line in head.split(b"\r\n")[1:]:
        if line.lower().startswith(b"content-length:"):
            try:
                length = int(line.split(b":", 1)[1])
            except ValueError:
                length = 0
    while len(response_body) < length:
        data = read_more(response_body)
        if not data:
            break
        response_body += data

    return status, response_body


def deposit_keys(host: str, port: int, verify, job_id: str,
                 data_key: bytes, output_key: bytes | None) -> None:
    """Hand a job's keys to an attested enclave over RA-TLS.

    `verify` is the attestation verifier — see `attest_channel`. There is no
    parameter for a public key or an expected binding, deliberately: both are
    established inside this call, from this connection, or the keys are not
    sent. A caller cannot accidentally supply a key from a registry and get an
    unauthenticated deposit that looks authenticated.

    The keys travel as base64 in the clear *inside* the channel. That is the
    point of doing RA-TLS at all: the channel is already authenticated and
    encrypted to a key only this enclave holds, so wrapping again under that
    same key would add ceremony and no security.

    Callers must zeroise their copies afterwards; this function does not own
    them.
    """
    conn, binding = open_channel(host, port)
    try:
        attest_channel(conn, host, binding, verify)
        body = {
            "job_id": job_id,
            "data_key": base64.b64encode(data_key).decode(),
        }
        if output_key is not None:
            body["output_key"] = base64.b64encode(output_key).decode()

        status, response = post_json(conn, host, "/enclave/key", body)
        if status != 200:
            # Deliberately does not echo the response: it is a reply to a
            # request whose body was key material.
            raise RaTlsError(f"enclave refused the key deposit: HTTP {status}")
    finally:
        _close(conn)


def _close(conn: SSL.Connection) -> None:
    try:
        conn.shutdown()
    except SSL.Error:
        pass
    try:
        conn.close()
    except Exception:
        pass
