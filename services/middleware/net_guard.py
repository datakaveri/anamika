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

import requests

#: Ports a dataset could plausibly live behind. Anything else is a scan.
ALLOWED_PORTS = {80, 443}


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


def fetch(url: str, *, timeout: int = 30, max_bytes: int | None = None) -> bytes:
    """Fetch a caller-supplied URL, or raise BlockedURL.

    Redirects are disabled: following one would re-enter the network with a
    location we never validated, which hands the whole check back to the caller.
    """
    resolve_public(url)

    resp = requests.get(url, timeout=timeout, stream=True, allow_redirects=False)
    if resp.is_redirect or resp.is_permanent_redirect:
        resp.close()
        raise BlockedURL("redirects are not followed")
    resp.raise_for_status()

    if max_bytes is None:
        return resp.content

    # Streamed with a running cap rather than trusting Content-Length, which a
    # hostile server is free to understate.
    chunks, total = [], 0
    for chunk in resp.iter_content(64 * 1024):
        total += len(chunk)
        if total > max_bytes:
            resp.close()
            raise BlockedURL(f"response exceeds {max_bytes} bytes")
        chunks.append(chunk)
    return b"".join(chunks)
