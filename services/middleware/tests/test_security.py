"""Security regressions that are cheap to reintroduce and expensive to notice.

Both of these were live defects: a server-side fetch of any caller-supplied URL
on a host where IMDS hands out a managed-identity token, and privacy sessions
readable by anyone holding a session id.

Run:  .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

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


class TestRedirectsNotFollowed(unittest.TestCase):
    def test_redirect_is_refused(self):
        """Following a redirect re-enters the network at a location that was
        never validated, handing the whole check back to the caller."""
        response = mock.Mock(is_redirect=True, is_permanent_redirect=False)
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), \
             mock.patch("requests.get", return_value=response):
            with self.assertRaises(net_guard.BlockedURL):
                net_guard.fetch("https://example.com/data.csv")
        response.close.assert_called_once()

    def test_oversized_response_is_cut_off(self):
        """Streamed with a running cap rather than trusting Content-Length,
        which a hostile server is free to understate."""
        response = mock.Mock(is_redirect=False, is_permanent_redirect=False)
        response.iter_content = lambda n: [b"x" * 1024] * 100
        with mock.patch("socket.getaddrinfo", _resolves_to("93.184.216.34")), \
             mock.patch("requests.get", return_value=response):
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
