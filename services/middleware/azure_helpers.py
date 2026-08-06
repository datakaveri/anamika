import requests
import logging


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
