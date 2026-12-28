"""Guard for server-side fetches of caller-supplied URLs.

A URL that a user hands us and we then fetch is a request made from *inside* the
trust boundary. On this host that reaches two things a user must never touch:

  * the Azure Instance Metadata Service at 169.254.169.254, which will hand out
    a managed-identity token — and this middleware's identity can start and
    deallocate fleet VMs;
  * everything else on the private network, including the enclaves themselves on
    port 4000.

So the rule is an allowlist of *shapes* (https, public address) rather than a
blocklist of hosts. Resolution happens here, once, and the caller connects to
the address that was checked — resolving separately would leave a DNS-rebinding
window between the check and the connection.
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse

import certifi
import requests
import urllib3

#: Ports a dataset could plausibly live behind. Anything else is a scan.
ALLOWED_PORTS = {80, 443}

#: Budget for reaching the host, separate from waiting for its answer. A dropped
#: packet to an address that is not listening otherwise costs the whole read
#: timeout.
CONNECT_TIMEOUT = 5

#: Statuses urllib3 would follow if we let it. We do not.
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})


class BlockedURL(ValueError):
    """The URL is syntactically fine but points somewhere it must not."""


def _is_public(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    # link_local covers 169.254.0.0/16 — the metadata endpoint — and is the
    # single most important exclusion here.
    return not (
        addr.is_private or addr.is_loopback or addr.is_link_local
        or addr.is_multicast or addr.is_reserved or addr.is_unspecified
    )


def resolve_public(url: str) -> tuple[str, str]:
    """Validate `url` and resolve it to one public IP.

    Returns (ip, host). Raises BlockedURL with a reason safe to show a caller —
    the message must not become an oracle for what does and does not exist on
    the internal network, so it says "not permitted", never "connection refused".
    """
    try:
        parsed = urlparse(url)
    except ValueError as e:
        raise BlockedURL(f"malformed URL: {e}") from e

    if parsed.scheme != "https":
        raise BlockedURL("only https URLs are accepted")
    if not parsed.hostname:
        raise BlockedURL("URL has no host")

    port = parsed.port or 443
    if port not in ALLOWED_PORTS:
        raise BlockedURL(f"port {port} is not permitted")

    try:
        infos = socket.getaddrinfo(parsed.hostname, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise BlockedURL(f"could not resolve host: {e}") from e

    addresses = {info[4][0] for info in infos}
    if not addresses:
        raise BlockedURL("host did not resolve")

    # EVERY address must be public. A name that resolves to both a public and a
    # private address is the classic bypass: the check passes on one, the
    # connection lands on the other.
    for ip in addresses:
        if not _is_public(ip):
            raise BlockedURL("URL resolves to a non-public address")

    return sorted(addresses)[0], parsed.hostname


def _read_capped(resp, max_bytes: int | None, truncate: bool = False) -> bytes:
    if max_bytes is None:
        return resp.read()

    # Streamed with a running cap rather than trusting Content-Length, which a
    # hostile server is free to understate.
    chunks, total = [], 0
    for chunk in resp.stream(64 * 1024):
        total += len(chunk)
        if total > max_bytes:
            if truncate:
                # The caller wants the head of the file, not all of it: stop reading
                # here and drop the connection rather than download the rest.
                chunks.append(chunk[: len(chunk) - (total - max_bytes)])
                break
            raise BlockedURL(f"response exceeds {max_bytes} bytes")
        chunks.append(chunk)
    return b"".join(chunks)


def fetch(url: str, *, timeout: int = 30, max_bytes: int | None = None,
          truncate: bool = False) -> bytes:
    """Fetch a caller-supplied URL, or raise BlockedURL.

    The connection is pinned to the address `resolve_public` validated. This is
    the point of the module and it was the one thing missing: handing the URL
    back to `requests` re-resolved it, and the second answer need not match the
    first. A name that answers public once and private a moment later passed the
    check and was then connected to anyway — the exact DNS-rebinding window the
    docstring above claimed to close.

    Pinning the address does not weaken TLS. `server_hostname` still drives SNI
    and `assert_hostname` still drives the name checked against the
    certificate, both set to the hostname rather than the IP — so an attacker
    who controls DNS still cannot present a certificate that validates. (Left to
    default, urllib3 would check the certificate against the pool's host, which
    here is the IP, and nothing would ever validate.)

    Redirects are disabled: following one would re-enter the network with a
    location we never validated, which hands the whole check back to the caller.

    With truncate=True a response over max_bytes is cut at max_bytes instead of
    refused: for callers that only need the start of a file.
    """
    ip, host = resolve_public(url)
    parsed = urlparse(url)
    port = parsed.port or 443
    target = parsed.path or "/"
    if parsed.query:
        target += f"?{parsed.query}"

    pool = urllib3.HTTPSConnectionPool(
        ip,
        port=port,
        cert_reqs="CERT_REQUIRED",
        ca_certs=certifi.where(),
        assert_hostname=host,
        server_hostname=host,
        timeout=urllib3.Timeout(connect=CONNECT_TIMEOUT, read=timeout),
        retries=False,
    )
    try:
        try:
            resp = pool.request("GET", target, headers={"Host": host},
                                redirect=False, preload_content=False)
        except urllib3.exceptions.TimeoutError as e:
            # Re-raised in the shapes callers already handle. Leaking urllib3's
            # exception hierarchy through a module whose whole surface has been
            # `requests` would break every caller's except clause.
            raise requests.exceptions.Timeout(str(e)) from e
        except urllib3.exceptions.HTTPError as e:
            raise requests.exceptions.RequestException(str(e)) from e

        try:
            if resp.status in REDIRECT_STATUSES:
                raise BlockedURL("redirects are not followed")
            if resp.status >= 400:
                raise requests.exceptions.HTTPError(
                    f"{resp.status} fetching dataset from {host}")
            return _read_capped(resp, max_bytes, truncate)
        finally:
            # Not drained: after a truncated read the rest of the body is never
            # downloaded; pool.close() below drops the connection.
            resp.release_conn()
    finally:
        pool.close()
