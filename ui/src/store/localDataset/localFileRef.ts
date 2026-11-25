// Module-level ref to hold the uploaded File object across components.
// File is non-serializable so it cannot live in Redux.
//
// For a folder upload `file` is the SAMPLE — the one file every preview,
// viewer and scan reads — and `bundle` is the tar of the whole folder, which is
// what actually gets uploaded. `bundle` is null for a single-file upload.
//
// `fhirWrap` (2026-11-24) is set when the picked file was FHIR but not a Bundle
// (a single resource, a JSON array of resources, or NDJSON) and `file` is the
// collection Bundle it was wrapped into (utils/fhirDetect.ts). It names the
// wrapped File, so a later pick that replaces `file` makes it stale by itself.
import type { FhirWrap } from "@/utils/fhirDetect";

export const localFileRef: {
	file: File | null;
	bundle: File | null;
	fhirWrap: (FhirWrap & { file: File }) | null;
} = {
	file: null,
	bundle: null,
	fhirWrap: null,
};
