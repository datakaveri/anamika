export const pageContainerSx = { p: 3 } as const;

export const choiceGridSx = {
	display: "flex",
	flexWrap: "wrap",
	justifyContent: "flex-start",
	alignItems: "stretch",
	gap: "32px",
	maxWidth: 1180,
} as const;

/**
 * The card surface of the wizard pages (fill, border, radius, shadow), on its
 * own so pages outside the wizard (e.g. /dev/ocr) can put their panels on the
 * same surface instead of MUI's default Paper. `background` is the shorthand on
 * purpose: it also clears the white elevation overlay MUI paints on a dark Paper.
 */
export const panelSurfaceSx = (isDark: boolean) =>
	({
		borderRadius: "20px",
		background: isDark
			? "linear-gradient(160deg, #121926, #0e1420)"
			: "rgba(255, 255, 255, 0.92)",
		border: isDark
			? "1px solid #1c2a3e"
			: "1px solid rgba(203, 213, 225, 0.9)",
		boxShadow: isDark
			? "0 12px 30px rgba(0,0,0,0.4)"
			: "0 12px 30px rgba(15, 23, 42, 0.10)",
	}) as const;

export const choiceBoxSx = (isDark: boolean, accent: string) =>
	({
		position: "relative",
		overflow: "hidden",
		flex: "1 1 460px",
		maxWidth: 520,
		display: "flex",
		flexDirection: "column",
		...panelSurfaceSx(isDark),
		padding: "40px 36px",
		transition: "transform 0.25s ease, box-shadow 0.25s ease",
		// A soft blurred spot of the card's own accent colour tucked in the
		// corner — negative z-index keeps it pinned behind the icon/copy
		// regardless of DOM order, so it reads as ambient colour rather than
		// a flat card on a flat page.
		"&::before": {
			content: '""',
			position: "absolute",
			top: -70,
			right: -70,
			width: 200,
			height: 200,
			borderRadius: "50%",
			background: accent,
			opacity: isDark ? 0.22 : 0.14,
			filter: "blur(48px)",
			zIndex: -1,
			pointerEvents: "none",
		},
		"&:hover": {
			transform: "translateY(-4px)",
			boxShadow: isDark
				? "0 0 26px rgba(45,212,167,0.16)"
				: "0 16px 36px rgba(15, 23, 42, 0.16)",
		},
	}) as const;

export const choiceIconWrapSx = (accent: string) =>
	({
		width: 64,
		height: 64,
		borderRadius: "16px",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		background: `${accent}1a`,
		color: accent,
		marginBottom: "20px",
		"& svg": { fontSize: 32 },
	}) as const;

export const choiceBulletListSx = {
	listStyle: "none",
	padding: 0,
	margin: "20px 0 0",
	display: "flex",
	flexDirection: "column",
	gap: "10px",
	flexGrow: 1,
} as const;
