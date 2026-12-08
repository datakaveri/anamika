import type { MaskingMode } from "@/components/pages/KAnonymization/Masking/CharacterSelector";

/**
 * Index-based masking only makes sense when every sample lines up on the same
 * character positions. Once values vary in length, a fixed index grid masks the
 * wrong characters for shorter/longer rows, so regex-based rules (anchored to a
 * delimiter or a start/end marker) are the safer default.
 */
export function getDefaultMaskingMode(sampleValues: string[]): MaskingMode {
	const nonEmpty = sampleValues.filter((v) => v.length > 0);
	if (nonEmpty.length < 2) return "index";
	const firstLength = nonEmpty[0].length;
	const allSameLength = nonEmpty.every((v) => v.length === firstLength);
	return allSameLength ? "index" : "regex";
}
