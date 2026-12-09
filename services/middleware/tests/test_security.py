"""Security regressions that are cheap to reintroduce and expensive to notice.

Both of these were live defects: a server-side fetch of any caller-supplied URL
on a host where IMDS hands out a managed-identity token, and privacy sessions
readable by anyone holding a session id.

Run:  .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

import base64
import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import net_guard  # noqa: E402


def _resolves_to(ip: str):
    """Pretend DNS returns exactly `ip` for any name."""
    return lambda host, port, **kw: [(2, 1, 6, "", (ip, port))]


class TestBlockedDestinations(unittest.TestCase):
    """The addresses a user-supplied URL must never reach from inside the host."""

    def test_imds_is_blocked(self):
        """169.254.169.254 hands out a managed-identity token, and this host's
        identity can start and deallocate fleet VMs. The single most important
        address on the list."""
        with mock.patch("socket.getaddrinfo", _resolves_to("169.254.169.254")):
            with self.assertRaises(net_guard.BlockedURL):
                net_guard.resolve_public("https://metadata.example.com/token")

    def test_private_ranges_are_blocked(self):
        # 10.30.1.4 is a real enclave on the fleet network.
        for ip in ("10.30.1.4", "172.16.0.1", "192.168.1.1", "127.0.0.1", "0.0.0.0"):
            with mock.patch("socket.getaddrinfo", _resolves_to(ip)):
                with self.assertRaises(net_guard.BlockedURL, msg=f"{ip} was allowed"):
                    net_guard.resolve_public("https://internal.example.com/data.csv")

    def test_ipv6_loopback_and_link_local_are_blocked(self):
        for ip in ("::1", "fe80::1", "fc00::1"):
            with mock.patch("socket.getaddrinfo", _resolves_to(ip)):
                with self.assertRaises(net_guard.BlockedURL, msg=f"{ip} was allowed"):
                    net_guard.resolve_public("https://internal.example.com/data.csv")

    def test_a_public_address_is_allowed(self):
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")):
            ip, host = net_guard.resolve_public("https://example.com/data.csv")
        self.assertEqual(ip, "93.184.216.34")
        self.assertEqual(host, "example.com")

    def test_split_horizon_dns_is_blocked(self):
        """A name resolving to both a public and a private address is the classic
        bypass: the check passes on one, the connection lands on the other."""
        both = lambda host, port, **kw: [  # noqa: E731
            (2, 1, 6, "", ("93.184.216.34", port)),
            (2, 1, 6, "", ("169.254.169.254", port)),
        ]
        with mock.patch("socket.getaddrinfo", both):
            with self.assertRaises(net_guard.BlockedURL):
                net_guard.resolve_public("https://sneaky.example.com/data.csv")


class TestURLShape(unittest.TestCase):
    def test_non_https_schemes_are_rejected(self):
        for url in ("http://example.com/x.csv", "file:///etc/passwd",
                    "gopher://example.com/", "ftp://example.com/x"):
            with self.assertRaises(net_guard.BlockedURL, msg=f"{url} was allowed"):
                net_guard.resolve_public(url)

    def test_unusual_ports_are_rejected(self):
        """Enclaves listen on 4000; Redis, Postgres and friends listen elsewhere.
        Nothing a dataset lives behind needs a port outside 80/443."""
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")):
            with self.assertRaises(net_guard.BlockedURL):
                net_guard.resolve_public("https://example.com:4000/data.csv")

    def test_missing_host_is_rejected(self):
        with self.assertRaises(net_guard.BlockedURL):
            net_guard.resolve_public("https:///data.csv")


class _FakeResponse:
    def __init__(self, status=200, body=b"col\n1\n"):
        self.status = status
        self._body = body
        self.released = False

    def read(self):
        return self._body

    def stream(self, size):
        for i in range(0, len(self._body), size):
            yield self._body[i:i + size]

    def release_conn(self):
        self.released = True


class _FakePool:
    """Captures how the connection was configured, and answers without one."""

    last: dict = {}

    def __init__(self, host, **kwargs):
        _FakePool.last = {"host": host, **kwargs}
        self.closed = False
        self.response = _FakeResponse()

    def request(self, method, target, **kwargs):
        _FakePool.last["target"] = target
        _FakePool.last["headers"] = kwargs.get("headers")
        return self.response

    def close(self):
        self.closed = True


def _pool_patch():
    return mock.patch("net_guard.urllib3.HTTPSConnectionPool", _FakePool)


class TestConnectionIsPinnedToTheValidatedAddress(unittest.TestCase):
    """Validating a URL and then handing it back to a library that resolves it
    again is not a check — it is a race the caller controls."""

    def test_the_connection_uses_the_address_that_was_validated(self):
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), _pool_patch():
            net_guard.fetch("https://example.com/data.csv")
        self.assertEqual(_FakePool.last["host"], "93.184.216.34",
                         "the pool must be opened against the checked IP, not the name")

    def test_a_rebinding_second_answer_cannot_move_the_connection(self):
        """The attack this module exists to stop: a name that resolves public
        for the check and to the metadata service a moment later."""
        answers = ["93.184.216.34", "169.254.169.254"]

        def flipping(host, port, **kw):
            ip = answers.pop(0) if len(answers) > 1 else answers[0]
            return [(2, 1, 6, "", (ip, port))]

        with mock.patch("socket.getaddrinfo", flipping), _pool_patch():
            net_guard.fetch("https://example.com/data.csv")

        self.assertEqual(_FakePool.last["host"], "93.184.216.34")
        self.assertNotEqual(_FakePool.last["host"], "169.254.169.254",
                            "the second DNS answer must not reach the socket")

    def test_tls_still_validates_against_the_hostname(self):
        """Pinning the address must not become a way to skip certificate
        checking: left to default, urllib3 would check the cert against the
        pool's host, which here is an IP, and nothing would ever match."""
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), _pool_patch():
            net_guard.fetch("https://example.com/data.csv")
        self.assertEqual(_FakePool.last["server_hostname"], "example.com")
        self.assertEqual(_FakePool.last["assert_hostname"], "example.com")
        self.assertEqual(_FakePool.last["cert_reqs"], "CERT_REQUIRED")
        self.assertEqual(_FakePool.last["headers"]["Host"], "example.com")

    def test_the_path_and_query_survive_pinning(self):
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), _pool_patch():
            net_guard.fetch("https://example.com/a/b.csv?v=2")
        self.assertEqual(_FakePool.last["target"], "/a/b.csv?v=2")


class TestRedirectsNotFollowed(unittest.TestCase):
    def test_redirect_is_refused(self):
        """Following a redirect re-enters the network at a location that was
        never validated, handing the whole check back to the caller."""
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), _pool_patch():
            with mock.patch.object(_FakePool, "request",
                                   lambda self, m, t, **kw: _FakeResponse(status=302)):
                with self.assertRaises(net_guard.BlockedURL):
                    net_guard.fetch("https://example.com/data.csv")

    def test_oversized_response_is_cut_off(self):
        """Streamed with a running cap rather than trusting Content-Length,
        which a hostile server is free to understate."""
        big = _FakeResponse(body=b"x" * 102_400)
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), _pool_patch():
            with mock.patch.object(_FakePool, "request", lambda self, m, t, **kw: big):
                with self.assertRaises(net_guard.BlockedURL):
                    net_guard.fetch("https://example.com/data.csv", max_bytes=4096)


class TestPrivacySessionOwnership(unittest.TestCase):
    """A session holds the raw uploaded CSV and the derived config, so an
    unguarded session id is a bearer token for another user's data."""

    def setUp(self):
        from routes import privacy
        self.privacy = privacy
        privacy._sessions.clear()

    def test_owner_can_read_their_session(self):
        s = self.privacy._make_session("d.csv", b"a,b\n1,2\n", owner_sub="user-a")
        got = self.privacy._get_owned_session(s["session_id"], "user-a")
        self.assertIsNotNone(got)
        self.assertEqual(got["session_id"], s["session_id"])

    def test_another_user_cannot_read_it(self):
        s = self.privacy._make_session("d.csv", b"a,b\n1,2\n", owner_sub="user-a")
        self.assertIsNone(self.privacy._get_owned_session(s["session_id"], "user-b"))

    def test_anonymous_cannot_read_an_owned_session(self):
        s = self.privacy._make_session("d.csv", b"a,b\n1,2\n", owner_sub="user-a")
        self.assertIsNone(self.privacy._get_owned_session(s["session_id"], None))

    def test_missing_and_foreign_are_indistinguishable(self):
        """Both return None so callers answer 404 either way — confirming that a
        session id exists is itself a leak."""
        s = self.privacy._make_session("d.csv", b"x", owner_sub="user-a")
        self.assertIsNone(self.privacy._get_owned_session(s["session_id"], "user-b"))
        self.assertIsNone(self.privacy._get_owned_session("no-such-session", "user-b"))

    def test_the_public_accessor_enforces_ownership(self):
        """enclave-manager reaches sessions through `get_session`, which used to
        be an unowned lookup — the way *around* the check rather than through
        it. The pipeline routes inject a session's hierarchies and k into the
        payload, so a foreign id there steers someone else's anonymisation."""
        s = self.privacy._make_session("d.csv", b"a,b\n1,2\n", owner_sub="user-a")
        self.assertIsNotNone(self.privacy.get_session(s["session_id"], "user-a"))
        self.assertIsNone(self.privacy.get_session(s["session_id"], "user-b"))


class TestOneDecoderForTheUserToken(unittest.TestCase):
    """Identity must come from `auth`, which is the only thing honouring JWT_VERIFY.

    Two modules used to decode the Keycloak token themselves — same
    `sub or username or email` chain, but unconditionally unverified and with no
    reference to the flag. Setting JWT_VERIFY=1 would have protected jobs while
    privacy sessions and pipeline forwarding carried on trusting whatever a
    caller pasted into the header, which is a checked front door and an
    unchecked side door onto the same lock.

    Not a test that verification is *on* — it is deliberately off. A test that
    the switch would reach everywhere when it is thrown.
    """

    def test_privacy_identity_delegates_to_auth(self):
        from routes import privacy
        with mock.patch("auth.current_sub", return_value="user-from-auth"):
            self.assertEqual(privacy._extract_username_from_request(), "user-from-auth")

    def test_enclave_manager_identity_delegates_to_auth(self):
        # `enclave-manager.py` is hyphenated and so cannot be imported by name;
        # importing it would also construct the Flask app and read DPconfig.json.
        # The delegation is asserted on the source instead.
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, "enclave-manager.py")) as fh:
            source = fh.read()
        self.assertIn("return auth.current_sub()", source)
        self.assertNotIn("urlsafe_b64decode", source,
                         "enclave-manager decoded a user token itself again")

    def test_no_module_hand_rolls_a_user_token_decode(self):
        """The MAA decoder in enclave/attestation.py is a different token for a
        different purpose and is deliberately excluded."""
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        offenders = []
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames
                           if d not in {".git", ".venv", "__pycache__", "tests", "tools"}]
            for name in filenames:
                if not name.endswith(".py"):
                    continue
                path = os.path.join(dirpath, name)
                rel = os.path.relpath(path, root)
                if rel in ("auth.py", os.path.join("enclave", "attestation.py")):
                    continue
                with open(path) as fh:
                    if "urlsafe_b64decode" in fh.read():
                        offenders.append(rel)
        self.assertEqual(offenders, [],
                         f"these decode a token without honouring JWT_VERIFY: {offenders}")


class TestCallbackSourceGuard(unittest.TestCase):
    """`POST /internal/jobs/<id>/callback` sets a job's output_url, so reaching
    it is enough to complete an arbitrary job with an attacker-chosen address.

    The shared secret is one factor and it is a weak one: it is the same string
    on six machines and cannot be rotated atomically, which is how it ended up
    committed to git in the first place. The network check is the factor that
    does not depend on anything staying secret.
    """

    def setUp(self):
        from routes import jobs
        self.jobs = jobs
        self._saved = os.environ.get("CALLBACK_ALLOWED_CIDRS")
        os.environ.pop("CALLBACK_ALLOWED_CIDRS", None)

    def tearDown(self):
        if self._saved is None:
            os.environ.pop("CALLBACK_ALLOWED_CIDRS", None)
        else:
            os.environ["CALLBACK_ALLOWED_CIDRS"] = self._saved

    def test_the_fleet_subnet_is_allowed(self):
        for ip in ("10.30.1.4", "10.30.2.4", "10.30.5.4", "127.0.0.1"):
            self.assertTrue(self.jobs._callback_source_allowed(ip), f"{ip} was refused")

    def test_the_public_internet_is_refused(self):
        for ip in ("93.184.216.34", "4.240.9.35", "172.16.0.4", "192.168.1.10"):
            self.assertFalse(self.jobs._callback_source_allowed(ip), f"{ip} was allowed")

    def test_an_ipv4_mapped_address_still_matches(self):
        """A dual-stack socket reports 10.30.1.4 as ::ffff:10.30.1.4, which
        matches no IPv4 network until it is unmapped — the fleet's callbacks
        would all have been refused."""
        self.assertTrue(self.jobs._callback_source_allowed("::ffff:10.30.1.4"))

    def test_a_missing_or_malformed_address_is_refused(self):
        for value in (None, "", "not-an-ip"):
            self.assertFalse(self.jobs._callback_source_allowed(value))

    def test_a_mistyped_cidr_does_not_open_the_door(self):
        """Silently falling back to allow-all on a typo is how a guard becomes
        decoration. The bad entry is dropped; the good one still applies."""
        os.environ["CALLBACK_ALLOWED_CIDRS"] = "10.30.0.0/16,not-a-cidr"
        self.assertTrue(self.jobs._callback_source_allowed("10.30.1.4"))
        self.assertFalse(self.jobs._callback_source_allowed("93.184.216.34"))

    def test_the_check_can_be_turned_off_deliberately(self):
        os.environ["CALLBACK_ALLOWED_CIDRS"] = ""
        self.assertTrue(self.jobs._callback_source_allowed("93.184.216.34"))


class TestTheSecretIsNotInTheRepo(unittest.TestCase):
    def test_the_unit_file_carries_no_inline_secret(self):
        """It did, and that made repo read access enough to complete any job."""
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, "buffermiddleware.service")) as fh:
            unit = fh.read()
        for line in unit.splitlines():
            stripped = line.strip()
            if stripped.startswith("#"):
                continue
            self.assertNotRegex(
                stripped, r"^Environment=TEE_CALLBACK_SECRET=.+",
                "the callback secret must be loaded from a file, not committed")
        self.assertIn("EnvironmentFile=/etc/p3dx/callback.conf", unit)


def _bearer(sub: str) -> dict:
    payload = base64.urlsafe_b64encode(
        json.dumps({"sub": sub}).encode()).decode().rstrip("=")
    return {"Authorization": f"Bearer e30.{payload}.sig"}


class TestPrivacyRoutesRejectForeignSessions(unittest.TestCase):
    """The unit check is only worth as much as the routes that call it.

    Four routes looked sessions up without an owner. Each one reaches the raw
    CSV or the derived config, so this is the difference between a session id
    being a handle and being a bearer token for someone else's dataset.
    """

    def setUp(self):
        from flask import Flask
        from routes import privacy

        self.privacy = privacy
        privacy._sessions.clear()
        app = Flask(__name__)
        app.config["TESTING"] = True
        privacy.register_privacy_routes(app)
        self.client = app.test_client()
        self.session = privacy._make_session("d.csv", b"a,b\n1,2\n", owner_sub="user-a")

    def _post(self, path, sub, **body):
        body["session_id"] = self.session["session_id"]
        return self.client.post(path, json=body, headers=_bearer(sub))

    def test_a_foreign_caller_gets_404_on_every_dataset_route(self):
        # /privacy/chat is deliberately NOT here: a caller who does not own the
        # session is treated like a caller with no session at all — a general
        # question, forwarded message-only. The dataset routes still 404, and
        # that chat leaks nothing is asserted separately below.
        for path, extra in (
            ("/privacy/suggest", {"confirmed_identifiers": []}),
            ("/privacy/build-hierarchies", {}),
            ("/privacy/refine", {"column": "a"}),
        ):
            with self.subTest(path=path):
                resp = self._post(path, "user-b", **extra)
                self.assertEqual(resp.status_code, 404,
                                 f"{path} exposed user-a's session to user-b")

    def _capture_llm(self):
        """Patch _post_to_llm to record the forwarded payload and answer 200."""
        captured = {}

        class _Resp:
            status_code = 200

            def json(self):
                return {"response": "ok", "followups": [], "updates": None}

        def _fake(path, **kwargs):
            captured["path"] = path
            captured["json"] = kwargs.get("json")
            return _Resp()

        return captured, mock.patch.object(self.privacy, "_post_to_llm", side_effect=_fake)

    def test_foreign_chat_forwards_only_the_message_no_session_data(self):
        """The security property that replaces the old blanket 404: a caller who
        does not own the session may still ask a general question, but the
        fallback must carry ONLY their own message — never the owner's dataset
        profile, derived context, or chat history."""
        captured, patch = self._capture_llm()
        with patch:
            resp = self._post("/privacy/chat", "user-b", message="What is k-anonymity?")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(captured["path"], "/chat")
        self.assertEqual(set(captured["json"].keys()), {"message"},
                         "foreign chat forwarded session-derived fields to the LLM")
        self.assertEqual(captured["json"]["message"], "What is k-anonymity?")

    def test_anonymous_chat_also_forwards_only_the_message(self):
        captured, patch = self._capture_llm()
        with patch:
            resp = self.client.post("/privacy/chat",
                                    json={"session_id": self.session["session_id"],
                                          "message": "hi"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(set(captured["json"].keys()), {"message"})

    def test_sessionless_chat_is_not_404(self):
        """The bug this fixes: a general question with no session at all used to
        404, so the global chat panel never worked before a scan."""
        captured, patch = self._capture_llm()
        with patch:
            resp = self.client.post("/privacy/chat", json={"message": "hi"},
                                    headers=_bearer("user-b"))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(set(captured["json"].keys()), {"message"})

    def test_owner_chat_still_forwards_dataset_profile_and_history(self):
        """The obvious trap while fixing the fallback: regressing the session
        path so masking loses its samples and follow-ups lose their history."""
        self.session["phase2_result"] = {"columns": []}
        self.session["chat_history"] = [{"role": "user", "content": "earlier"}]
        captured, patch = self._capture_llm()
        with patch:
            resp = self._post("/privacy/chat", "user-a", message="use tokenization instead")
        self.assertEqual(resp.status_code, 200)
        for field in ("message", "dataset_profile", "context", "history"):
            self.assertIn(field, captured["json"],
                          f"owner chat dropped {field} — a silent feature break")

    def test_chat_forwards_the_request_id(self):
        """X-Request-ID must reach the LLM so one UI action is traceable across
        both hops. Exercises the real header injection in _post_to_llm."""
        seen = {}

        class _Resp:
            status_code = 200
            headers = {}

            def json(self):
                return {"response": "ok", "followups": [], "updates": None}

        def _fake_post(url, **kwargs):
            seen["headers"] = kwargs.get("headers") or {}
            return _Resp()

        with mock.patch.object(self.privacy.requests, "post", side_effect=_fake_post):
            self.client.post("/privacy/chat", json={"message": "hi"},
                             headers={**_bearer("user-b"), "X-Request-ID": "req-abc-123"})
        self.assertEqual(seen["headers"].get("X-Request-ID"), "req-abc-123")

    def test_the_owner_is_not_locked_out(self):
        """The check must reject the stranger without breaking the user — a
        session route that 404s its own owner is just an outage."""
        self.session["phase1_result"] = {"quasi_identifiers": {"categorical": []}}
        resp = self._post("/privacy/build-hierarchies", "user-a")
        self.assertNotEqual(resp.status_code, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
