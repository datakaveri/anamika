import type { TagLookup } from "./dicom";

/**
 * Load the PS3.6 data dictionary (≈5,100 tags) and return a lookup.
 *
 * Kept out of the main bundle: only the all-tags viewer needs names for tags a
 * technique cannot act on, so the ~190 KB table is fetched the first time that
 * viewer opens and cached for every later call.
 */
let loading: Promise<TagLookup> | null = null;

export function loadDicomDictionary(): Promise<TagLookup> {
	loading ??= import("./dicomDictionary.generated").then(({ DICOM_DICTIONARY }) =>
		buildLookup(DICOM_DICTIONARY)
	);
	return loading;
}

/** Exported for tests; parses the generated "<tag> <VR> <keyword>" lines. */
export function buildLookup(source: string): TagLookup {
	const exact = new Map<string, { vr: string; keyword: string }>();
	// Repeating groups (60xx3000 OverlayData, …): x matches any hex digit.
	const patterns: { re: RegExp; entry: { vr: string; keyword: string } }[] = [];
	source.split("\n").forEach((line) => {
		const [tag, vr, keyword] = line.split(" ");
		if (!tag || !keyword) return;
		const entry = { vr: vr === "-" ? "" : vr, keyword };
		if (tag.includes("x")) {
			patterns.push({ re: new RegExp(`^${tag.replace(/x/g, "[0-9a-f]")}$`), entry });
		} else {
			exact.set(tag, entry);
		}
	});
	return (tag: string) => {
		const t = tag.toLowerCase();
		return exact.get(t) ?? patterns.find((p) => p.re.test(t))?.entry;
	};
}
