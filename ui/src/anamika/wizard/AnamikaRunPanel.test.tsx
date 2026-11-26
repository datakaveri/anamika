// @ts-nocheck
import { describe, expect, test } from "bun:test";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import AnamikaRunPanel from "./AnamikaRunPanel";
import { planBundle } from "../prep/bundlePrep";
import { memoryProgressStore } from "../transfer/uploadProgress";
import { protectedColumns } from "./wizardJob";
import { validateManifest } from "../bundle/manifest";

const CONFIG = {
	data_type: "healthcare",
	healthcare: { SKALD: true, k_anonymize: { k: 5 }, hashing_with_salt: ["regno"], encrypt: [{ ssn: { format_preserving: true } }], sheet_joins: [{ left: "Patients", right: "Visits", on: ["id"], how: "outer" }] },
};
const TABLES = [{ name: "Patients", header: ["id", "regno", "ssn"] }, { name: "Visits", header: ["id", "ward"] }];

function fakes() {
	const log: string[] = [];
	const seen: any = {};
	const ao = {
		listKeys: async () => [{ key_id: "kid-1", name: "regno salt", kind: "hmac_salt", created_at: "" }],
		createJob: async (r: any) => { log.push("create"); seen.request = r; return { job_id: "job-abc123", state: "CREATED", confidential: true, upload_url: "https://b/c/staging/job-abc123?sig=1" }; },
		sendJobKey: async () => { log.push("key"); return {} as any; },
		uploaded: async () => { log.push("uploaded"); },
		saveKey: async (p: any) => ({ key_id: "kid-new", name: p.name, kind: p.kind, created_at: "" }),
		uploadUrl: async () => ({ upload_url: "" }),
	};
	const prepare = async () => {
		log.push("prepare");
		const input = { kind: "rows", sourceFormat: "xlsx", tables: [{ name: "Patients", blob: new Blob(["id,regno,ssn\n1,r1,s1\n"]) }, { name: "Visits", blob: new Blob(["id,ward\n1,A\n"]) }] };
		return { input, plan: await planBundle(input) };
	};
	const upload = () => async (a: any) => { log.push("upload"); seen.manifest = a.manifest; return [{ name: "manifest.enc", bytes: 1, sha256: "0".repeat(64) }]; };
	return { ao, prepare, upload, log, seen };
}
const props = (f: any, over = {}) => ({
	ao: f.ao, app: "kanon", config: CONFIG, dataSummary: "hospital.xlsx, 2 sheets (one table each)", columns: protectedColumns(CONFIG, TABLES),
	label: "hospital.xlsx", folder: false, prepare: f.prepare, upload: f.upload, onDone: async () => {}, onPrevious: () => {}, progressStore: memoryProgressStore(), ...over,
});

describe("AnamikaRunPanel", () => {
	test("shows the wizard's protected columns, with the technique each came from, and the per-column key choice", async () => {
		cleanup();
		const f = fakes();
		render(<AnamikaRunPanel {...props(f)} />);
		expect(screen.getByText("regno")).toBeInTheDocument();
		expect(screen.getByText("ssn")).toBeInTheDocument();
		expect(screen.getByText(/Hashing: regno/)).toBeInTheDocument();
		expect(screen.getByText(/Format-preserving encryption: ssn/)).toBeInTheDocument();
		expect(screen.getAllByText("New key (this job only)").length).toBe(2);
		expect(f.log).toEqual([]); // nothing happens before the click
	});

	test("run: the wizard's config is the manifest config, sheets are tables, a saved key reaches request and manifest, and the request carries no names", async () => {
		cleanup();
		const f = fakes();
		let done: any = null;
		render(<AnamikaRunPanel {...props(f, { onDone: async (s) => { done = s; }, dataType: "xlsx" })} />);
		await waitFor(() => expect(screen.getByText("Hashing: regno", { exact: false })).toBeInTheDocument());
		// Choose the saved key for regno.
		fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
		fireEvent.click(await screen.findByText("Use saved key"));
		fireEvent.mouseDown(screen.getAllByRole("combobox")[1]);
		fireEvent.click(await screen.findByText("regno salt"));
		fireEvent.click(screen.getByText("Encrypt and run"));
		await waitFor(() => expect(done).not.toBeNull());
		expect(f.log).toEqual(["prepare", "create", "key", "upload", "uploaded"]);
		expect(f.seen.manifest.config).toEqual(CONFIG);
		expect(f.seen.manifest.tables.map((t) => t.name)).toEqual(["Patients", "Visits"]);
		expect(validateManifest(f.seen.manifest)).toEqual([]);
		expect(f.seen.manifest.keys).toEqual([{ slot: "key-00", column: "regno", kind: "hmac_salt", table: "Patients" }]);
		expect(f.seen.request.keys).toEqual([{ slot: "key-00", key_id: "kid-1" }]);
		expect(f.seen.request.data_type).toBe("xlsx");
		const wire = JSON.stringify(f.seen.request);
		for (const secret of ["regno", "ssn", "Patients", "healthcare"]) expect(wire).not.toContain(secret);
		expect(done.jobId).toBe("job-abc123");
	});

	test("a config that could not be built blocks the run and says why", () => {
		cleanup();
		const f = fakes();
		render(<AnamikaRunPanel {...props(f, { config: null, configError: "The DICOM configuration is not valid." })} />);
		expect(screen.getAllByText("The DICOM configuration is not valid.").length).toBeGreaterThan(0);
		expect(screen.getByText("Encrypt and run").closest("button").disabled).toBe(true);
	});

	test("explore-k is offered for SKALD only; Previous goes back; OCR is flagged not confidential", () => {
		cleanup();
		const f = fakes();
		let back = 0;
		const { rerender } = render(<AnamikaRunPanel {...props(f, { onPrevious: () => back++ })} />);
		expect(screen.getByText(/Explore k first/)).toBeInTheDocument();
		fireEvent.click(screen.getByText("Previous"));
		expect(back).toBe(1);
		rerender(<AnamikaRunPanel {...props(f, { app: "skald_dicom", columns: [] })} />);
		expect(screen.queryByText(/Explore k first/)).toBeNull();
		rerender(<AnamikaRunPanel {...props(f, { app: "ocr", columns: [] })} />);
		expect(screen.getByText(/not confidential compute/i)).toBeInTheDocument();
	});

	test("an upload failure is reported on the step and leaves it usable", async () => {
		cleanup();
		const f = fakes();
		render(<AnamikaRunPanel {...props(f, { upload: () => async () => { throw new Error("storage said no"); } })} />);
		fireEvent.click(screen.getByText("Encrypt and run"));
		await waitFor(() => expect(screen.getByText("storage said no")).toBeInTheDocument());
		expect(screen.getByText("Encrypt and run").closest("button").disabled).toBe(false);
	});
});
