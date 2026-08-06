import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "@/store/store";
import { setVerified } from "@/store/attestationStatus/attestationStatusSlice";
import { DEV_ATTESTATION, tee_url } from "@/environments/environments";

/**
 * Marks attestation verified from the local mock enclave, for development only.
 *
 * Deliberately dispatches the same `setVerified` action with claims in the real
 * MAA shape (`x-ms-runtime.client-payload["public key"]`) rather than setting
 * the TEE public key directly. That way `extractPublicKeyFromJwtClaims` and
 * `useTeePublicKey` run exactly as they do in production — if the claim shape
 * changes, local dev breaks too, which is what we want.
 *
 * No-ops unless DEV_ATTESTATION is on (dev build + explicit env var), so this
 * is compiled out of production bundles entirely.
 */
export const useDevAttestation = () => {
	const dispatch = useDispatch<AppDispatch>();
	const status = useSelector((state: RootState) => state.attestationStatus.status);

	useEffect(() => {
		if (!DEV_ATTESTATION || status === "verified") return;
		let cancelled = false;

		(async () => {
			try {
				const res = await fetch(`${tee_url.url}/enclave/dev/attestation`);
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				const claims = await res.json();
				if (cancelled) return;
				dispatch(
					setVerified({
						issuer: claims.iss ?? tee_url.url,
						exp: claims.exp ?? Math.floor(Date.now() / 1000) + 3600,
						iat: claims.iat ?? Math.floor(Date.now() / 1000),
						claims,
					})
				);
				console.info(
					"[dev] Attestation stubbed from the mock enclave at %s. " +
						"This path does not exist in production builds.",
					tee_url.url
				);
			} catch (e) {
				console.warn(
					"[dev] VITE_DEV_ATTESTATION=1 but the mock enclave is unreachable at %s — " +
						"start it with: python3 tools/mock_enclave.py --port 8787 (%s)",
					tee_url.url,
					e instanceof Error ? e.message : e
				);
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [dispatch, status]);
};
