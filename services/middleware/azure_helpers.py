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
