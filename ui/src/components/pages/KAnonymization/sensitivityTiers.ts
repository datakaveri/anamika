/**
 * The four sensitivity tiers, and which technique belongs to which.
 *
 * Two screens show this classification — the Privacy Assistant's suggestions
 * and the configuration page's review — and they have to agree, because the
 * second is what the first turns into. Keeping the colours and the
 * technique→tier mapping here means a column that sat in the orange box in the
 * assistant is still orange on the page it lands on.
 */
export type TierKey = "high" | "moderate" | "indirect" | "insensitive";

/** Fill/border colour — the one the tier card wears. */
export const TIER_COLOR: Record<TierKey, string> = {
	high: "#dc2626",
	moderate: "#ea580c",
	indirect: "#eab308",
	insensitive: "#0f766e",
};

/**
 * Darker sibling of TIER_COLOR, for text and for chips.
 *
 * The indirect tier's yellow is the reason this exists: #eab308 is readable as
 * a large bold heading on its own near-white card and illegible as small text
 * on a tint of itself.
 */
export const TIER_INK: Record<TierKey, string> = {
	high: "#b91c1c",
	moderate: "#c2410c",
	indirect: "#a16207",
	insensitive: "#0f766e",
};

/** Page-tinted background for the tier card. */
export const TIER_BG: Record<TierKey, string> = {
	high: "#fef2f2",
	moderate: "#fffbeb",
	indirect: "#fefce8",
	insensitive: "#f0fdfa",
};

/**
 * The same four tints on a dark ground.
 *
 * TIER_BG is a set of near-white pastels, so in dark mode the four tier cards
 * were the brightest block on the page — sitting directly above the technique
 * panels the step is actually for. These carry the same hue at the same job
 * (name the tier at a glance) by tinting the dark panel instead of a white one.
 *
 * Deliberately alpha rather than flat hex: the cards sit on both the page shell
 * and, in the assistant, a panel, and a tint keeps them consistent on either.
 */
export const TIER_BG_DARK: Record<TierKey, string> = {
	high: "rgba(220, 38, 38, 0.12)",
	moderate: "rgba(234, 88, 12, 0.12)",
	indirect: "rgba(234, 179, 8, 0.12)",
	insensitive: "rgba(45, 212, 167, 0.10)",
};

/**
 * Tier text colour for a dark ground.
 *
 * TIER_INK is the *darker* sibling of TIER_COLOR, chosen to sit on a near-white
 * card; every one of those inverts here. These are the lighter siblings, and
 * the teal follows the rest of the dark palette rather than staying on #0f766e,
 * which is too dark to read on the panel.
 */
export const TIER_INK_DARK: Record<TierKey, string> = {
	high: "#f87171",
	moderate: "#fb923c",
	indirect: "#facc15",
	insensitive: "#2dd4a7",
};

/** Card fill for the active mode. */
export const tierBg = (tier: TierKey, isDark: boolean) =>
	isDark ? TIER_BG_DARK[tier] : TIER_BG[tier];

/**
 * Text colour for the active mode.
 *
 * The two callers start from different light-mode colours — the config page
 * writes its heading in TIER_COLOR, the assistant writes its body text in the
 * darker TIER_INK — so they get one helper each rather than one that would have
 * to change light mode for one of them to serve both.
 */
export const tierInk = (tier: TierKey, isDark: boolean) =>
	isDark ? TIER_INK_DARK[tier] : TIER_INK[tier];

export const tierAccent = (tier: TierKey, isDark: boolean) =>
	isDark ? TIER_INK_DARK[tier] : TIER_COLOR[tier];

/**
 * Technique → tier.
 *
 * Covers both vocabularies: the assistant's suggestion keys
 * (`quasi_categorical`, `sensitive`) and the form's operation names
 * (`SKALD`, `k_anonymize`, `free_text_anonymization`), because the same
 * mapping is asked for in both places.
 */
export const TECHNIQUE_TIER: Record<string, TierKey> = {
	suppress: "high",
	sensitive: "high",

	hashing_with_salt: "moderate",
	encrypt: "moderate",
	encrypt_standard: "moderate",
	masking: "moderate",
	tokenization: "moderate",
	charcloak: "moderate",
	free_text_anonymization: "moderate",

	quasi_categorical: "indirect",
	quasi_numerical: "indirect",
	quasi_identifiers: "indirect",
	SKALD: "indirect",
	k_anonymize: "indirect",
};

/** Falls back to the insensitive tier, so an unmapped technique still renders. */
export const tierOfTechnique = (technique: string): TierKey =>
	TECHNIQUE_TIER[technique] ?? "insensitive";

/** Chip styling for a column, in its technique's tier colours. */
export const tierChipSx = (technique: string, isDark = false) => {
	const tier = tierOfTechnique(technique);
	return {
		// The fill is already an alpha tint of the tier colour, so it works on
		// either ground unchanged; only the ink has to flip.
		background: `${TIER_COLOR[tier]}1f`,
		color: tierInk(tier, isDark),
		border: `1px solid ${TIER_COLOR[tier]}59`,
		fontWeight: 600,
	};
};
