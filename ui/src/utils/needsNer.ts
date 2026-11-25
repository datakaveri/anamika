/**
 * Whether a job's config turns on free-text NER (2026-11-22).
 *
 * The middleware can't read a job's config (it's encrypted for the enclave),
 * so the UI tells it, as a plain `needs_ner` flag on POST /jobs. The scheduler
 * then boots the NER TEE alongside the k-anon TEE. The flag carries no data and
 * changes nothing about how the job runs: without the NER TEE, the k-anon TEE
 * runs the free-text stage itself. Unreadable config → false, as before.
 */
export function configNeedsNer(config: ArrayBuffer | Uint8Array | null | undefined): boolean {
	if (!config) return false;
	let doc: unknown;
	try {
		doc = JSON.parse(new TextDecoder().decode(config));
	} catch {
		return false;
	}
	if (!doc || typeof doc !== "object") return false;
	const d = doc as Record<string, unknown>;
	const sections: unknown[] = [d];
	if (typeof d.data_type === "string") sections.push(d[d.data_type]);
	for (const s of sections) {
		const block = s && typeof s === "object" ? (s as Record<string, unknown>).free_text_anonymization : undefined;
		if (block && typeof block === "object" && (block as Record<string, unknown>).enabled === true) return true;
	}
	return dicomNeedsNer(d.dicom_deidentify);
}

/**
 * DICOM (2026-11-23): the shared NER engine is used by the
 * free_text_anonymization tag action and by shared_ner.pixel_text. Without the
 * NER TEE the first leaves those tags blank and the second changes nothing, so
 * the job still runs; booting it just lets the redaction happen.
 */
function dicomNeedsNer(block: unknown): boolean {
	if (!block || typeof block !== "object") return false;
	const b = block as Record<string, unknown>;
	const shared = b.shared_ner as Record<string, unknown> | undefined;
	if (shared && typeof shared === "object" && shared.pixel_text === true) return true;
	const actions = b.tag_actions;
	if (!actions || typeof actions !== "object") return false;
	return Object.values(actions as Record<string, unknown>).some(
		(a) => !!a && typeof a === "object" && (a as Record<string, unknown>).action === "free_text_anonymization"
	);
}
