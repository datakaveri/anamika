import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { detectFhirBundleFile } from "./fhirConfig";
import { readNonBundleFhir, wrapNonBundleFhirFile, wrapInBundle } from "./fhirDetect";

const patient = { resourceType: "Patient", id: "p1", name: [{ family: "Rao", given: ["Asha"] }] };
const obs = { resourceType: "Observation", id: "o1", subject: { reference: "Patient/p1" }, status: "final" };
const file = (text: string, name = "x.json") => new File([text], name, { type: "application/json" });

describe("readNonBundleFhir", () => {
	it("recognises a single resource, an array of resources and FHIR NDJSON", () => {
		expect(readNonBundleFhir(JSON.stringify(patient))?.shape).toBe("resource");
		expect(readNonBundleFhir(JSON.stringify([patient, obs]))?.shape).toBe("array");
		const nd = readNonBundleFhir(`${JSON.stringify(patient)}\n\n${JSON.stringify(obs)}\r\n`);
		expect(nd?.shape).toBe("ndjson");
		expect(nd?.resources.map((r) => r.resourceType)).toEqual(["Patient", "Observation"]);
	});

	it("leaves Bundles and every plain JSON alone", () => {
		expect(readNonBundleFhir(JSON.stringify(wrapInBundle([patient])))).toBeNull();
		for (const plain of [
			{ case_id: "C1", total_pages: 1, pages: [{ extracted_data: { patient_name: "A" } }] }, // NHA page extraction
			{ resourceType: "Customer", id: 1 }, // not a FHIR type name
			{ resourcetype: "Patient" }, // wrong key case
			{ name: "Patient" },
			[],
			[patient, { name: "not fhir" }], // one stray element rejects the array
			[wrapInBundle([patient])], // bundles are not merged
			"Patient",
			42,
		]) {
			expect(readNonBundleFhir(JSON.stringify(plain))).toBeNull();
		}
		expect(readNonBundleFhir(`${JSON.stringify(patient)}\n{"id": 2}`)).toBeNull(); // mixed NDJSON
		expect(readNonBundleFhir(`${JSON.stringify(patient)}\nnot json`)).toBeNull();
		expect(readNonBundleFhir("")).toBeNull();
	});

	it("tolerates a byte-order mark", () => {
		expect(readNonBundleFhir(`﻿${JSON.stringify(patient)}`)?.shape).toBe("resource");
	});
});

describe("wrapNonBundleFhirFile", () => {
	it("wraps NDJSON into a collection Bundle the FHIR flow detects, resources unchanged and in order", async () => {
		const out = await wrapNonBundleFhirFile(file(`${JSON.stringify(patient)}\n${JSON.stringify(obs)}\n`, "export.ndjson"));
		expect(out).not.toBeNull();
		expect(out!.file.name).toBe("export.json");
		expect(out!.wrap).toEqual({ shape: "ndjson", originalName: "export.ndjson", counts: { Patient: 1, Observation: 1 }, total: 2 });
		const doc = JSON.parse(await out!.file.text());
		expect(doc).toEqual({ resourceType: "Bundle", type: "collection", entry: [{ resource: patient }, { resource: obs }] });
		expect(await detectFhirBundleFile(out!.file)).toBe(true);
	});

	it("returns null for a Bundle and for plain JSON, so the file is used as it is", async () => {
		expect(await wrapNonBundleFhirFile(file(JSON.stringify(wrapInBundle([patient]))))).toBeNull();
		expect(await wrapNonBundleFhirFile(file(JSON.stringify({ case_id: "C1", pages: [] })))).toBeNull();
		expect(await wrapNonBundleFhirFile(file(""))).toBeNull();
	});
});

// The real NHA samples on this machine, when present: the FHIR Bundles stay Bundles,
// the page-extraction JSONs (also named *.fhir.json by NHA) stay plain JSON.
const NHA = join(homedir(), "k-anonymisation", "data");
describe.skipIf(!existsSync(join(NHA, "nha_fhir")))("real NHA files", () => {
	it("classifies nha_fhir as Bundles and nha as plain JSON", async () => {
		for (const name of readdirSync(join(NHA, "nha_fhir"))) {
			const f = file(readFileSync(join(NHA, "nha_fhir", name), "utf8"), name);
			expect(await detectFhirBundleFile(f)).toBe(true);
			expect(await wrapNonBundleFhirFile(f)).toBeNull();
		}
		for (const name of readdirSync(join(NHA, "nha"))) {
			const f = file(readFileSync(join(NHA, "nha", name), "utf8"), name);
			expect(await detectFhirBundleFile(f)).toBe(false);
			expect(await wrapNonBundleFhirFile(f)).toBeNull();
		}
	});

	it("wraps the resources of a real Bundle, exported as NDJSON, back into an equivalent Bundle", async () => {
		const name = readdirSync(join(NHA, "nha_fhir"))[0];
		const bundle = JSON.parse(readFileSync(join(NHA, "nha_fhir", name), "utf8"));
		const resources = bundle.entry.map((e: { resource: unknown }) => e.resource);
		const out = await wrapNonBundleFhirFile(file(resources.map((r: unknown) => JSON.stringify(r)).join("\n"), "x.ndjson"));
		expect(out!.wrap.total).toBe(resources.length);
		expect(JSON.parse(await out!.file.text()).entry.map((e: { resource: unknown }) => e.resource)).toEqual(resources);
	});
});
