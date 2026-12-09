/**
 * The cloud flow's input URL, when it names a folder rather than one blob.
 *
 * A folder is an Azure Blob "virtual directory": a path prefix ending in "/".
 * The trailing slash is the whole signal — it travels inside the encrypted URL
 * payload, which is the only part of a blob-mode job the enclave sees besides
 * the config, so it is how the enclave knows to list instead of download.
 *
 * Listing is a container-level operation. With the enclave's own Azure identity
 * (how the sample URLs work — they carry no SAS) its read role normally covers
 * it. A pasted SAS token is a different matter: one scoped to a single blob, or
 * without list permission, lets the enclave read files it cannot find.
 */

/** "…/container/scans/2025/" → "2025". Empty when the URL has no folder segment. */
export function blobFolderName(url: string): string {
	try {
		const segments = new URL(url.trim()).pathname.split("/").filter(Boolean);
		return segments.length >= 2 ? decodeURIComponent(segments[segments.length - 1]) : "";
	} catch {
		return "";
	}
}

/**
 * Why this input URL will not work, or null. Only checks what can be known from
 * the URL itself; whether the folder exists is the enclave's to find out.
 */
export function blobInputUrlProblem(url: string, isFolder: boolean): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url.trim());
	} catch {
		return null; // validateUrl reports malformed URLs
	}
	const endsWithSlash = parsed.pathname.endsWith("/");

	if (!isFolder) {
		return endsWithSlash
			? "This looks like a folder URL (it ends with /). To run every file in a folder, " +
					"choose “A folder” on the Data step; otherwise give the URL of one file."
			: null;
	}

	if (parsed.pathname.split("/").filter(Boolean).length < 2) {
		return "Give the folder inside a container — https://<account>.blob.core.windows.net/<container>/<folder>/ — not the container alone.";
	}
	if (!endsWithSlash) {
		return "A folder URL ends with / — e.g. …/<container>/<folder>/. Without it this names one file.";
	}

	const q = parsed.searchParams;
	if (q.has("sig")) {
		const sr = q.get("sr");
		if (sr && sr !== "c" && sr !== "d") {
			return `This SAS token is scoped to a single blob (sr=${sr}), so the folder cannot be listed. Use a container or directory SAS (sr=c or sr=d).`;
		}
		const srt = q.get("srt");
		if (srt && !srt.includes("c")) {
			return `This account SAS does not cover containers (srt=${srt}), so the folder cannot be listed. It needs srt to include c.`;
		}
		const sp = q.get("sp");
		if (sp && !(sp.includes("r") && sp.includes("l"))) {
			return `This SAS token allows "${sp}"; reading a folder needs both read and list (sp=rl).`;
		}
	}
	return null;
}
