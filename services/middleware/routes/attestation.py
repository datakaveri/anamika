"""`GET /attestation` — what the browser checks before trusting this service.

Under the old design the browser fetched `GET /fleet/keys` and verified an
attestation per processing enclave, wrapping its data key once per machine
because it could not know which would run the job. That endpoint is going away.
This one replaces it: one attestation, one key, one wrap.

The response deliberately includes the public key twice over — once inside the
signed `maa_jwt`, and once as `public_key` beside it. **The one beside it is a
convenience for display and comparison only.** A client that wraps its key for
`public_key` without verifying the token has gained nothing at all: this service
would be handing out a key and asserting it is trustworthy, which is precisely
the role a TEE design exists to remove. The UI must take the key from inside the
verified token.

Unauthenticated on purpose. A user has to be able to verify what this machine is
*before* deciding to trust it with anything, including their identity — and the
response contains only public values: a signed statement about this machine and
a public key.
"""

from __future__ import annotations

import logging

from flask import jsonify

from enclave import attestation, identity

log = logging.getLogger(__name__)


def register_attestation_routes(app):

    @app.route("/attestation", methods=["GET"])
    def middleware_attestation():
        # Before anything else: can this machine still *use* the key it is about
        # to advertise? A cached token plus an unsealable private key is the one
        # state where every other signal looks healthy and the user's upload is
        # already lost. Refuse to hand out the key rather than find out later.
        if not identity.is_usable():
            return jsonify({
                "error": "Identity unusable",
                "message": (
                    "This middleware cannot use its own private key, so a data "
                    "key wrapped for it could never be opened. Do not upload."
                ),
            }), 503

        try:
            record = attestation.current()
        except Exception as e:
            # 503 rather than 500: the service is running but cannot presently
            # prove what it is, and a client's correct response is to refuse to
            # upload and try later — not to proceed without the proof.
            log.exception("could not produce middleware attestation")
            return jsonify({
                "error": "Attestation unavailable",
                "message": (
                    "This middleware could not produce an attestation, so it "
                    "cannot be verified. Do not send data until it can."
                ),
                "detail": str(e),
            }), 503

        return jsonify({
            "maa_jwt": record["maa_jwt"],
            # Convenience copy. Verify the token and read the key from inside it.
            "public_key": record["public_key"],
            "fingerprint": record["fingerprint"],
            "jwt_exp": record["exp"],
            "key_wrap": "RSA-OAEP-SHA256",
        }), 200

    @app.route("/attestation/identity", methods=["GET"])
    def middleware_identity():
        """The public key alone, for a client that already holds a valid token
        and only wants to confirm the key has not rotated underneath it."""
        try:
            return jsonify({
                "public_key": identity.public_key_b64(),
                "fingerprint": identity.fingerprint(),
            }), 200
        except OSError:
            return jsonify({
                "error": "No identity",
                "message": "This middleware has no keypair yet.",
            }), 503
