/**
 * Attestation policy for the AO's token (not the TEE fleet's).
 *
 * The fleet policy fetches reference values from the middleware's
 * /enclave/referencevalues. Those describe the fleet's VMs: applied to the AO
 * they would either be absent (checking nothing) or, once the fleet publishes
 * values, reject every AO token. So the AO has its own policy:
 *
 *   1. The hardware claims, exactly as for the fleet: genuine, Azure-compliant,
 *      non-debuggable SEV-SNP (verifyHardwareClaims).
 *   2. The VM identity: x-ms-azurevm-vmid must equal the AO VM's id pinned in this
 *      build (VITE_ANAMIKA_AO_VM_ID). Azure signs it, it survives reboots and
 *      kernel updates, and it changes only if the VM is recreated. Without it,
 *      any genuine confidential VM that could answer for the AO's address would
 *      pass.
 *
 * What this does NOT prove, and why codeIdentityVerified stays false: the AO's
 * token measures only firmware and secure boot (launch measurement, PCRs 0-7).
 * Neither the kernel nor the AO container is measured, so pinning those values
 * would not say which AO code runs. That needs an immutable, measured AO image,
 * which is future work. The launch measurement is deliberately not pinned: it
 * changes with Azure firmware updates and would stop every job when it does.
 */
import { verifyHardwareClaims, type PolicyResult } from "@/components/ReusableComponents/MAAVerification/AttestationPolicyValidator";

export function aoAttestationPolicy(claims: any, expectedVmId: string): PolicyResult {
	verifyHardwareClaims(claims);
	const want = expectedVmId.trim().toLowerCase();
	if (!want) {
		console.warn("[attestation] AO VM id is not pinned in this build (VITE_ANAMIKA_AO_VM_ID): any genuine confidential VM would be accepted as the AO.");
		return { codeIdentityVerified: false };
	}
	const got = String(claims?.["x-ms-azurevm-vmid"] ?? "").trim().toLowerCase();
	if (!got) throw new Error("The AO's attestation token does not name its VM (x-ms-azurevm-vmid).");
	if (got !== want) throw new Error("This is not the Anamika AO's VM: its VM id differs from the one pinned in this build.");
	return { codeIdentityVerified: false };
}
