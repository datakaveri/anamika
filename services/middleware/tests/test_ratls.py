"""Tests for the RA-TLS channel.

Runs a real TLS server on localhost with a real self-signed certificate and does
a real handshake — the mechanism is the thing under test, so stubbing the TLS
layer would test nothing. No enclave and no Azure required.

The assertions that matter are the negative ones. An RA-TLS client that skips
its checks establishes a perfectly working encrypted channel to an attacker, and
looks identical to one that works until someone is actually attacked. So each
check has a test that presents exactly the situation it exists to catch.
"""

from __future__ import annotations

import base64
import json
import os
import select
import socket
import sys
import threading
import time
import unittest

from OpenSSL import SSL

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from cryptography import x509  # noqa: E402
from cryptography.hazmat.primitives import hashes, serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: E402
from cryptography.x509.oid import NameOID  # noqa: E402
import datetime  # noqa: E402

from jobs import ratls  # noqa: E402


def make_cert(tmpdir: str, name: str) -> tuple[str, str, str]:
    """A self-signed cert, as an enclave would generate per run.

    Returns (cert_path, key_path, spki_b64) where spki_b64 is what the enclave
    would publish inside its attestation token.
    """
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject).issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
        .sign(key, hashes.SHA256())
    )
    cert_path = os.path.join(tmpdir, f"{name}.crt")
    key_path = os.path.join(tmpdir, f"{name}.key")
    with open(cert_path, "wb") as fh:
        fh.write(cert.public_bytes(serialization.Encoding.PEM))
    with open(key_path, "wb") as fh:
        fh.write(key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ))
    spki = base64.b64encode(key.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )).decode()
    return cert_path, key_path, spki


class EnclaveStub:
    """A pyOpenSSL TLS server standing in for the enclave's key endpoint.

    Deliberately not the stdlib ssl server. Two reasons: it must handle
    concurrent connections (a single-threaded one blocks the second handshake
    until the first request arrives, which is a hang, not a test), and it must
    be able to call export_keying_material so a test can prove BOTH ends derive
    the same channel binding. Python's ssl module exposes no exporter, so a
    stdlib server could never verify that property.
    """

    def __init__(self, cert_path: str, key_path: str):
        self.received: list = []
        self.bindings: list = []
        self._stop = threading.Event()

        self.context = SSL.Context(SSL.TLS_SERVER_METHOD)
        self.context.use_certificate_file(cert_path)
        self.context.use_privatekey_file(key_path)

        self.sock = socket.socket()
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(8)
        self.port = self.sock.getsockname()[1]
        self.thread = threading.Thread(target=self._accept_loop, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        try:
            self.sock.close()
        except OSError:
            pass

    def _accept_loop(self):
        while not self._stop.is_set():
            try:
                raw, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._serve, args=(raw,), daemon=True).start()

    def _serve(self, raw):
        raw.settimeout(10)
        conn = SSL.Connection(self.context, raw)
        conn.set_accept_state()
        try:
            _pump(conn.do_handshake, raw, 10)
            # The server's own view of the binding — what a real enclave would
            # put into its attestation payload.
            self.bindings.append(base64.b64encode(
                conn.export_keying_material(ratls.EXPORTER_LABEL, ratls.EXPORTER_LENGTH)
            ).decode())

            data = b""
            while b"\r\n\r\n" not in data:
                chunk = _pump(lambda: conn.recv(4096), raw, 10)
                if not chunk:
                    return
                data += chunk
            head, _, rest = data.partition(b"\r\n\r\n")
            length = 0
            for line in head.split(b"\r\n"):
                if line.lower().startswith(b"content-length:"):
                    length = int(line.split(b":")[1])
            while len(rest) < length:
                rest += _pump(lambda: conn.recv(4096), raw, 10)
            if rest:
                self.received.append(json.loads(rest))

            body = json.dumps({"ok": True}).encode()
            conn.sendall(
                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                + f"Content-Length: {len(body)}\r\n\r\n".encode() + body
            )
        except Exception:
            pass
        finally:
            try:
                conn.shutdown()
            except Exception:
                pass
            try:
                raw.close()
            except OSError:
                pass


def _pump(operation, sock, timeout: float):
    """Same WantRead/WantWrite pumping the client uses — a socket with a
    timeout is non-blocking as far as OpenSSL is concerned."""
    deadline = time.monotonic() + timeout
    while True:
        try:
            return operation()
        except SSL.WantReadError:
            if not select.select([sock], [], [], max(0, deadline - time.monotonic()))[0]:
                raise TimeoutError("server read timed out")
        except SSL.WantWriteError:
            if not select.select([], [sock], [], max(0, deadline - time.monotonic()))[1]:
                raise TimeoutError("server write timed out")


class RaTlsTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import tempfile
        cls.tmp = tempfile.mkdtemp(prefix="ratls-test-")
        cls.cert, cls.key, cls.spki = make_cert(cls.tmp, "enclave")
        # A second, unrelated identity — the "something else answering the port"
        # that cert binding exists to catch.
        cls.other_cert, cls.other_key, cls.other_spki = make_cert(cls.tmp, "impostor")

    @classmethod
    def tearDownClass(cls):
        import shutil
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        pass


class TestCertificateBinding(RaTlsTestCase):
    """The check that turns TLS into RA-TLS."""

    def test_channel_opens_when_the_cert_key_is_the_attested_key(self):
        with EnclaveStub(self.cert, self.key) as server:
            conn, binding = ratls.open_channel("127.0.0.1", server.port, self.spki)
            try:
                self.assertTrue(binding)
                self.assertEqual(len(base64.b64decode(binding)), ratls.EXPORTER_LENGTH)
            finally:
                ratls._close(conn)

    def test_a_different_key_is_refused(self):
        """A perfectly valid TLS server that is simply not the attested enclave.
        Without this check the connection succeeds and the key is handed to it."""
        with EnclaveStub(self.other_cert, self.other_key) as server:
            with self.assertRaises(ratls.RaTlsError) as ctx:
                ratls.open_channel("127.0.0.1", server.port, self.spki)
            self.assertIn("not the attested key", str(ctx.exception))

    def test_spki_matches_what_the_enclave_would_publish(self):
        """The middleware compares against a base64 DER SPKI taken from the
        attestation token, so both sides must normalise identically."""
        from OpenSSL import crypto
        with open(self.cert, "rb") as fh:
            cert = crypto.load_certificate(crypto.FILETYPE_PEM, fh.read())
        self.assertEqual(ratls.spki_b64(cert), self.spki)


class TestChannelBinding(RaTlsTestCase):
    """Closes the relay gap: a genuine attestation replayed onto someone else's
    TLS session."""

    def test_binding_is_derived_and_stable_within_a_connection(self):
        with EnclaveStub(self.cert, self.key) as server:
            conn, binding = ratls.open_channel("127.0.0.1", server.port, self.spki)
            try:
                self.assertEqual(binding, ratls.channel_binding(conn))
            finally:
                ratls._close(conn)

    def test_binding_differs_between_sessions(self):
        """If it did not, it would be useless as a per-session binding — an
        attacker could reuse one from an earlier handshake."""
        with EnclaveStub(self.cert, self.key) as server:
            conn_a, binding_a = ratls.open_channel("127.0.0.1", server.port, self.spki)
            conn_b, binding_b = ratls.open_channel("127.0.0.1", server.port, self.spki)
            try:
                self.assertNotEqual(binding_a, binding_b)
            finally:
                ratls._close(conn_a)
                ratls._close(conn_b)

    def test_both_ends_derive_the_same_binding(self):
        """The property the whole channel binding rests on.

        The enclave attests to a binding it computed from its side; the
        middleware checks it against one computed from ours. If the two ends
        ever disagreed, every dispatch would fail — and no amount of testing
        the client alone would reveal it.
        """
        with EnclaveStub(self.cert, self.key) as server:
            conn, client_binding = ratls.open_channel("127.0.0.1", server.port, self.spki)
            ratls._close(conn)
            for _ in range(50):
                if server.bindings:
                    break
                time.sleep(0.05)
        self.assertEqual(len(server.bindings), 1, "server never completed a handshake")
        self.assertEqual(client_binding, server.bindings[0])

    def test_a_binding_the_enclave_attested_is_accepted(self):
        """The happy path: the enclave publishes the digest of its own binding,
        and the middleware accepts the channel it belongs to."""
        with EnclaveStub(self.cert, self.key) as server:
            conn, binding = ratls.open_channel("127.0.0.1", server.port, self.spki)
            ratls._close(conn)
            for _ in range(50):
                if server.bindings:
                    break
                time.sleep(0.05)
            attested = ratls.expected_binding_digest(server.bindings[0])
            self.assertEqual(attested, ratls.expected_binding_digest(binding))

    def test_a_binding_from_an_earlier_session_is_refused(self):
        """Replay: a genuine digest, but for a TLS session that has ended.
        Each handshake derives a fresh value, so it cannot be reused."""
        with EnclaveStub(self.cert, self.key) as server:
            conn, binding = ratls.open_channel("127.0.0.1", server.port, self.spki)
            stale = ratls.expected_binding_digest(binding)
            ratls._close(conn)

            with self.assertRaises(ratls.RaTlsError) as ctx:
                ratls.open_channel("127.0.0.1", server.port, self.spki,
                                   attested_binding=stale)
            self.assertIn("channel binding mismatch", str(ctx.exception))

    def test_wrong_binding_is_refused(self):
        with EnclaveStub(self.cert, self.key) as server:
            with self.assertRaises(ratls.RaTlsError) as ctx:
                ratls.open_channel("127.0.0.1", server.port, self.spki,
                                   attested_binding="00" * 32)
            self.assertIn("relay", str(ctx.exception).lower())


class TestKeyDeposit(RaTlsTestCase):
    def test_keys_arrive_over_the_verified_channel(self):
        data_key, output_key = os.urandom(32), os.urandom(32)
        with EnclaveStub(self.cert, self.key) as server:
            ratls.deposit_keys("127.0.0.1", server.port, self.spki,
                               "job-123", data_key, output_key)
        self.assertEqual(len(server.received), 1)
        got = server.received[0]
        self.assertEqual(got["job_id"], "job-123")
        self.assertEqual(base64.b64decode(got["data_key"]), data_key)
        self.assertEqual(base64.b64decode(got["output_key"]), output_key)

    def test_no_key_is_sent_to_an_unverified_peer(self):
        """The whole point. A failed binding check must happen before any key
        material reaches the socket."""
        with EnclaveStub(self.other_cert, self.other_key) as server:
            with self.assertRaises(ratls.RaTlsError):
                ratls.deposit_keys("127.0.0.1", server.port, self.spki,
                                   "job-123", os.urandom(32), None)
        self.assertEqual(server.received, [],
                         "key material reached an unverified peer")

    def test_output_key_is_optional(self):
        with EnclaveStub(self.cert, self.key) as server:
            ratls.deposit_keys("127.0.0.1", server.port, self.spki,
                               "job-456", os.urandom(32), None)
        self.assertNotIn("output_key", server.received[0])

    def test_unreachable_enclave_raises_rather_than_hanging(self):
        with self.assertRaises(Exception):
            ratls.deposit_keys("127.0.0.1", 1, self.spki, "job", os.urandom(32), None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
