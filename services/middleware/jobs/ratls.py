"""RA-TLS: a TLS channel that is only trusted because an attestation vouches for it.

The middleware deposits a plaintext data key into a processing enclave. Ordinary
TLS is not enough for that: it proves you are talking to *someone* holding a
private key for a certificate, not that the someone is an attested enclave. A CA
cannot help either — the enclave's key is generated per run inside the enclave
and no CA has ever seen it.

So the certificate is bound to the attestation instead. The enclave generates its
per-run keypair, publishes the public half inside its MAA token, and serves TLS
with a self-signed certificate for that same key. The middleware then:

    1. verifies the attestation      (attest.verify — signature, SNP, PCRs, nonce)
    2. opens TLS and takes the peer certificate
    3. checks the certificate's SPKI equals the key from inside the token
    4. checks the channel binding the enclave attested to matches this channel
    5. only then sends the key

Step 3 is what makes it RA-TLS: without it you have an encrypted channel to
whoever answered the port. Step 4 closes the remaining gap, where an attacker
relays a genuine enclave's attestation while terminating TLS itself — the
binding is derived from the live TLS session, so a relayed one will not match.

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


def expected_binding_digest(binding: str) -> str:
    """What the enclave should have attested: sha256 of the binding, hex.

    Hashed rather than sent raw so the value in the attestation payload is a
    fixed size and reveals nothing about the session keys.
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


def open_channel(host: str, port: int, attested_public_key: str,
                 attested_binding: str | None = None) -> tuple[SSL.Connection, str]:
    """Open TLS to an enclave and tie it to a verified attestation.

    `attested_public_key` must come from `attest.verify(...).public_key` — i.e.
    from inside a signed token, never from a registry or a config file.

    `attested_binding` is the channel-binding digest the enclave published. When
    given it must match this connection. It is optional only so cert-key binding
    can be brought up first; production callers pass it.
    """
    conn = _connect(host, port)
    try:
        verify_peer_key(conn, attested_public_key)

        binding = channel_binding(conn)
        if attested_binding is not None:
            actual = expected_binding_digest(binding)
            if actual != attested_binding.strip().lower():
                raise RaTlsError(
                    "channel binding mismatch — the attestation belongs to a "
                    "different TLS session, which is what a relay looks like"
                )
        return conn, binding
    except Exception:
        _close(conn)
        raise


def post_json(conn: SSL.Connection, host: str, path: str, body: dict) -> tuple[int, bytes]:
    """Minimal HTTP POST over an established RA-TLS connection.

    Hand-rolled rather than via `requests` because the connection must be the
    one whose binding was verified — handing the socket to a library that may
    pool, retry, or reconnect would silently break that tie.
    """
    payload = json.dumps(body).encode()
    request = (
        f"POST {path} HTTP/1.1\r\n"
        f"Host: {host}\r\n"
        "Content-Type: application/json\r\n"
        f"Content-Length: {len(payload)}\r\n"
        "Connection: close\r\n\r\n"
    ).encode() + payload

    sock = getattr(conn, "_ratls_socket", None)
    try:
        _drive(lambda: conn.sendall(request), sock, IO_TIMEOUT, f"POST {path}")
        chunks = []
        while True:
            try:
                data = _drive(lambda: conn.recv(8192), sock, IO_TIMEOUT, f"reading {path}")
            except SSL.ZeroReturnError:
                break
            if not data:
                break
            chunks.append(data)
    except SSL.SysCallError:
        # The peer closed without a clean TLS shutdown. Common for a
        # `Connection: close` response; treat whatever arrived as the answer.
        pass
    except SSL.Error as e:
        raise RaTlsError(f"RA-TLS request to {path} failed: {e}") from e

    raw = b"".join(chunks)
    head, _, response_body = raw.partition(b"\r\n\r\n")
    try:
        status = int(head.split(b"\r\n", 1)[0].split(b" ")[1])
    except (IndexError, ValueError) as e:
        raise RaTlsError(f"unparseable HTTP response from {path}: {e}") from e
    return status, response_body


def deposit_keys(host: str, port: int, attested_public_key: str, job_id: str,
                 data_key: bytes, output_key: bytes | None,
                 attested_binding: str | None = None) -> None:
    """Hand a job's keys to an attested enclave over RA-TLS.

    The keys travel as base64 in the clear *inside* the channel. That is the
    point of doing RA-TLS at all: the channel is already authenticated and
    encrypted to a key only this enclave holds, so wrapping again under that
    same key would add ceremony and no security.

    Callers must zeroise their copies afterwards; this function does not own
    them.
    """
    conn, _ = open_channel(host, port, attested_public_key, attested_binding)
    try:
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
