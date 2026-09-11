/**
 * Turn a verified MAA token's claims into the rows the attestation page shows.
 *
 * Kept out of the component because what an attestation *says* is a security
 * statement, not presentation: it should be readable, testable, and reviewable
 * on its own. Every value here is read from the claims of a token whose
 * signature has already been checked against the pinned MAA issuer — nothing is
 * taken from configuration or from the response body around the token.
 *
 * Azure nests the hardware evidence under `x-ms-isolation-tee`; the outer claims
 * describe the VM's boot state. Both matter, so both are surfaced.
 */

export interface EvidenceRow {
	label: string;
	value: string;
	/** Long hex that should wrap/truncate rather than blow out the layout. */
	mono?: boolean;
	/** Something the reader should notice — a property that is NOT reassuring. */
	warn?: boolean;
	/** Why this row is worth looking at, shown as a tooltip. */
	hint?: string;
}

export interface AttestationEvidence {
	/** Genuine, non-debuggable confidential hardware holding the attested key. */
	hardwareVerified: boolean;
	/**
	 * Whether the *code* running inside it was checked against published
	 * reference values. Separate from `hardwareVerified` on purpose: proving the
	 * silicon is real is not the same as proving what it is running, and
	 * collapsing the two would tell the reader they have a guarantee they do not.
	 */
	codeIdentityVerified: boolean;
	rows: EvidenceRow[];
}

const truthy = (v: unknown): boolean =>
	v === true || v === "true" || v === "True" || v === 1 || v === "1";

const shorten = (hex: unknown, keep = 24): string => {
	const s = String(hex ?? "");
	if (!s) return "—";
	return s.length <= keep * 2 ? s : `${s.slice(0, keep)}…${s.slice(-8)}`;
};

/** `sevsnpvm` → `SEV-SNP`, so the page reads as prose rather than as a claim key. */
const prettyTeeType = (raw: unknown): string => {
	const s = String(raw ?? "").toLowerCase();
	if (s === "sevsnpvm") return "AMD SEV-SNP";
	if (s === "tdxvm") return "Intel TDX";
	if (!s) return "unknown";
	return String(raw);
};

export function buildAttestationEvidence(
	claims: Record<string, any> | null | undefined,
	opts: { fingerprint?: string | null; codeIdentityVerified: boolean }
): AttestationEvidence {
	const c = claims ?? {};
	const tee = (c["x-ms-isolation-tee"] ?? {}) as Record<string, any>;

	const teeType = tee["x-ms-attestation-type"] ?? c["x-ms-attestation-type"];
	const chipFamily = tee["x-ms-sevsnpvm-chip-family"];
	const debuggable = truthy(tee["x-ms-sevsnpvm-is-debuggable"]);
	const migratable = truthy(tee["x-ms-sevsnpvm-migration-allowed"]);
	const secureBoot = truthy(c["secureboot"]);
	const compliance = tee["x-ms-compliance-status"];

	// Hardware is only "verified" if the token actually described confidential
	// hardware AND that hardware is not debuggable. A debuggable enclave can be
	// inspected by the host, which defeats the point of sending it data.
	const hardwareVerified = Boolean(teeType) && !debuggable;

	const rows: EvidenceRow[] = [];

	if (opts.fingerprint) {
		rows.push({
			label: "Hash of Secure Environment",
			value: `sha256:${opts.fingerprint}`,
			mono: true,
			hint:
				"The public key taken from inside the verified token. Your dataset key " +
				"is wrapped to this and can only be opened by the machine that proved " +
				"it holds the matching private key.",
		});
	}

	rows.push({
		label: "Hardware",
		value: chipFamily ? `${prettyTeeType(teeType)} (AMD ${chipFamily})` : prettyTeeType(teeType),
		hint: "The confidential-computing technology the attestation was produced by.",
	});

	if (compliance) {
		rows.push({ label: "Compliance", value: String(compliance) });
	}

	rows.push({
		label: "Debuggable",
		value: debuggable ? "Yes — the host can inspect this secure environment" : "No",
		warn: debuggable,
		hint: "A debuggable secure environment offers no confidentiality against its host.",
	});

	rows.push({
		label: "Secure boot",
		value: secureBoot ? "Enabled" : "Not reported",
		warn: !secureBoot,
	});

	if (tee["x-ms-sevsnpvm-migration-allowed"] !== undefined) {
		rows.push({
			label: "Migration",
			value: migratable ? "Allowed" : "Not allowed",
			warn: migratable,
			hint: "A migratable VM can be moved by the host, weakening the guarantee.",
		});
	}

	if (tee["x-ms-sevsnpvm-launchmeasurement"]) {
		rows.push({
			label: "Launch measurement",
			value: shorten(tee["x-ms-sevsnpvm-launchmeasurement"]),
			mono: true,
			hint:
				"A hash of what was loaded into the confidential VM at boot. Checking " +
				"it against a published reference value is what proves which code is " +
				"running; that reference is not published yet.",
		});
	}

	if (c["x-ms-azurevm-osdistro"]) {
		const major = c["x-ms-azurevm-osversion-major"];
		const minor = c["x-ms-azurevm-osversion-minor"];
		const version = [major, minor].filter((v) => v !== undefined).join(".");
		rows.push({
			label: "Guest OS",
			value: version ? `${c["x-ms-azurevm-osdistro"]} ${version}` : String(c["x-ms-azurevm-osdistro"]),
		});
	}

	if (c["iss"]) {
		rows.push({
			label: "Attested by",
			value: String(c["iss"]),
			hint: "The attestation service whose signature was verified against its published keys.",
		});
	}

	return {
		hardwareVerified,
		codeIdentityVerified: opts.codeIdentityVerified,
		rows,
	};
}
