import os
import requests
import logging
from urllib.parse import urlparse

# Allowlist for the output-blob download proxies (/enclave/dicom-output and
# /enclave/output/download). Both write `<id>.enc` into the same account +
# container, so one allowlist covers both. Only blobs in this exact
# account+container, and only `.enc` files, can ever be fetched — this keeps
# the endpoints from being abused as an open proxy / SSRF against arbitrary
# URLs. Overridable via env if the output storage location changes.
OUTPUT_BLOB_HOST      = os.getenv("DICOM_OUTPUT_HOST", "anondata2.blob.core.windows.net")
OUTPUT_BLOB_CONTAINER = os.getenv("DICOM_OUTPUT_CONTAINER", "output-data")


def is_allowed_output_blob(blob_url: str) -> bool:
    """True only for https URLs pointing at the known output container's
    .enc blobs — no other host, no other container, no path traversal."""
    try:
        p = urlparse(blob_url)
    except Exception:
        return False
    if p.scheme != "https" or p.netloc != OUTPUT_BLOB_HOST:
        return False
    prefix = OUTPUT_BLOB_CONTAINER + "/"
    path = p.path.lstrip("/")
    if not path.startswith(prefix):
        return False
    blob_name = path[len(prefix):]
    return bool(blob_name) and ".." not in blob_name and blob_name.endswith(".enc")


def get_managed_identity_token(imds_config):
    resp = requests.get(
        imds_config["token_url"],
        params={
            "api-version": imds_config["api_version"],
            "resource": imds_config["resource"],
        },
        headers={"Metadata": "true"},
        timeout=5,
    )
    resp.raise_for_status()
    return resp.json()["access_token"]


def fetch_keyvault_secret(keyvault_config, imds_config):
    token = get_managed_identity_token(imds_config)
    resp = requests.get(
        keyvault_config["secret_url"],
        params={"api-version": keyvault_config["api_version"]},
        headers={"Authorization": f"Bearer {token}"},
        timeout=10,
    )
    resp.raise_for_status()
    return resp.json()


def get_blob_stream(blob_url, imds_config, api_version="2021-08-06", timeout=60):
    """Open a streaming GET on an Azure blob using the VM's Managed Identity.

    No SAS and no account key: authenticates with an Azure AD token from IMDS
    scoped to storage, so no credential is ever exposed to the client. Returns
    the streaming `requests.Response` (caller iterates `.iter_content(...)`).
    Raises `requests.HTTPError` on a non-2xx from storage.
    """
    token = get_managed_identity_token({**imds_config, "resource": "https://storage.azure.com/"})
    resp = requests.get(
        blob_url,
        headers={"Authorization": f"Bearer {token}", "x-ms-version": api_version},
        stream=True,
        timeout=timeout,
    )
    resp.raise_for_status()
    return resp
