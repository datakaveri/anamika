"""Azure control plane: start and deallocate TEE VMs.

The fleet runs fully on demand — every TEE is deallocated when idle and started
when the queue needs it. That trades ~90s-2min of cold start for not paying for
five confidential VMs to sit idle. (The docker layer cache lives on the managed
disk and survives deallocation, so `docker pull` no-ops on an unchanged digest;
the cold path is VM boot plus attestation, not an image download.)

Authentication is the VM's managed identity via IMDS, scoped to ARM. That
identity should hold a *custom* role granting only read/start/deallocate on
virtual machines in the fleet resource group — not Contributor, and not a scope
that includes anything but the fleet. This module is the only reason the
middleware has any control-plane power at all, so the blast radius of an SSRF
that reaches IMDS is exactly what this role allows. Keep it small.

Token caching is deliberate: without it every scheduler tick hits IMDS, and IMDS
throttles.
"""

from __future__ import annotations

import logging
import os
import threading
import time

import requests

ARM_BASE = "https://management.azure.com"
ARM_API_VERSION = os.getenv("AZURE_COMPUTE_API_VERSION", "2024-07-01")
IMDS_TOKEN_URL = os.getenv(
    "AZURE_IMDS_TOKEN_URL", "http://169.254.169.254/metadata/identity/oauth2/token"
)
IMDS_API_VERSION = os.getenv("AZURE_IMDS_API_VERSION", "2018-02-01")
#: Set when the middleware uses a user-assigned identity (the recommended
#: setup — a dedicated identity for fleet control, separate from blob access).
CLIENT_ID = os.getenv("AZURE_FLEET_IDENTITY_CLIENT_ID") or None

#: Set to "1" for local/mock runs. Power operations become no-ops that report
#: success, so the scheduler can be exercised end to end with no Azure at all.
DRY_RUN = os.getenv("AZURE_COMPUTE_DRY_RUN", "0") == "1"

_token_lock = threading.Lock()
_token: dict[str, object] = {"value": None, "expires_at": 0.0}


class ComputeError(RuntimeError):
    pass


def _access_token() -> str:
    with _token_lock:
        # 60s of slack so a token cannot expire between this check and the call
        # that uses it.
        if _token["value"] and time.time() < float(_token["expires_at"]) - 60:
            return str(_token["value"])

        params = {
            "api-version": IMDS_API_VERSION,
            "resource": "https://management.azure.com/",
        }
        if CLIENT_ID:
            params["client_id"] = CLIENT_ID
        try:
            resp = requests.get(
                IMDS_TOKEN_URL, params=params, headers={"Metadata": "true"}, timeout=5
            )
            resp.raise_for_status()
            data = resp.json()
        except (requests.exceptions.RequestException, ValueError) as e:
            raise ComputeError(f"IMDS token request failed: {e}") from e

        _token["value"] = data["access_token"]
        _token["expires_at"] = float(data.get("expires_on") or (time.time() + 3600))
        return str(_token["value"])


def _post(vm_resource_id: str, action: str, timeout: int = 30) -> None:
    url = f"{ARM_BASE}{vm_resource_id}/{action}"
    try:
        resp = requests.post(
            url,
            params={"api-version": ARM_API_VERSION},
            headers={"Authorization": f"Bearer {_access_token()}"},
            timeout=timeout,
        )
    except requests.exceptions.RequestException as e:
        raise ComputeError(f"{action} on {vm_resource_id} failed: {e}") from e
    # ARM answers 202 for these; they are long-running operations. We do not
    # poll the Azure-AsyncOperation header — the enclave's own /enclave/identity
    # becoming reachable is a better readiness signal than ARM's, and we have to
    # poll for that anyway.
    if resp.status_code not in (200, 202):
        raise ComputeError(f"{action} on {vm_resource_id} -> {resp.status_code}")


def start(vm_resource_id: str) -> None:
    if DRY_RUN:
        logging.warning("azure_compute DRY_RUN: pretending to start %s", vm_resource_id)
        return
    _post(vm_resource_id, "start")


def deallocate(vm_resource_id: str) -> None:
    """Deallocate, not `powerOff` — stopping without deallocating keeps billing."""
    if DRY_RUN:
        logging.warning("azure_compute DRY_RUN: pretending to deallocate %s", vm_resource_id)
        return
    _post(vm_resource_id, "deallocate")


def power_state(vm_resource_id: str) -> str:
    """Current power state as one of: running | deallocated | starting |
    deallocating | stopped | unknown.

    Derived from instanceView statuses, where Azure reports e.g.
    "PowerState/running". Anything unrecognised maps to "unknown", which the
    scheduler treats as not-assignable — failing closed is right here, since
    dispatching to a VM in an unknown state wastes a job.
    """
    if DRY_RUN:
        return "running"
    url = f"{ARM_BASE}{vm_resource_id}/instanceView"
    try:
        resp = requests.get(
            url,
            params={"api-version": ARM_API_VERSION},
            headers={"Authorization": f"Bearer {_access_token()}"},
            timeout=15,
        )
        resp.raise_for_status()
        statuses = resp.json().get("statuses", [])
    except (requests.exceptions.RequestException, ValueError) as e:
        logging.warning("power_state(%s) failed: %s", vm_resource_id, e)
        return "unknown"

    for status in statuses:
        code = str(status.get("code", ""))
        if code.startswith("PowerState/"):
            return code.split("/", 1)[1]
    return "unknown"
