// Module-level ref to hold the uploaded File object across components.
// File is non-serializable so it cannot live in Redux.
//
// For a folder upload `file` is the SAMPLE — the one file every preview,
// viewer and scan reads — and `bundle` is the tar of the whole folder, which is
// what actually gets uploaded. `bundle` is null for a single-file upload.
export const localFileRef: { file: File | null; bundle: File | null } = {
	file: null,
	bundle: null,
};
