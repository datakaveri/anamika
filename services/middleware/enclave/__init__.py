"""The middleware's own TEE identity.

Everything in here is about the middleware proving what *it* is, to a browser.
That is the opposite direction from `attest.py` and `jobs/ratls.py` at the repo
root, which are about the middleware checking what a *processing enclave* is.

    browser ──verifies──▶ middleware TEE ──verifies──▶ processing TEE
                          ^^^^^^^^^^^^^^                ^^^^^^^^^^^^^
                          this package                  attest.py, jobs/ratls.py

Modules:

    measure       code hash → PCR15, and the check that refuses a stale PCR15
    sealed_key    KEK sealed to the vTPM; private key encrypted under it
    identity      the long-lived keypair users wrap their data keys for
    attestation   mint and cache this machine's MAA token
"""
