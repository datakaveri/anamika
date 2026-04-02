export const pageContainerSx = { p: 3 } as const;

export const choiceSectionSx = {
	width: 1260,
	height: 92,
	mx: "auto",
	mb: 5,
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	gap: "20px",
	position: "relative",
} as const;

export const choiceArrowsSvgStyle = {
	position: "absolute",
	top: -64,
	left: 0,
	width: "100%",
	height: 70,
	pointerEvents: "none",
	overflow: "visible",
} as const;

export const architectureWrapperSx = {
	maxWidth: 1220,
	height: 760,
	mx: "auto",
	position: "relative",
} as const;

export const blockCardSx = {
	p: 2,
	textAlign: "center",
	borderRadius: "16px",
	background: "#ffffff",
	transition: "all 0.3s ease",
	"&:hover": {
		transform: "translateY(-4px)",
		boxShadow: "0 12px 30px rgba(0,0,0,0.12)",
	},
} as const;

export const clickableSx = (selectedBlock: string, id: string) =>
	({
		cursor: "pointer",
		border:
			selectedBlock === id
				? "2px solid rgba(37, 99, 235, 0.5)"
				: "2px solid transparent",
	}) as const;

export const popupPaperSx = (popupOpen: boolean, top: number, left: number) =>
	({
		position: "fixed",
		top,
		left,
		width: 420,
		maxWidth: "calc(100vw - 48px)",
		p: 2,
		borderRadius: "14px",
		background: "linear-gradient(135deg, #ffffff, #f8fafc)",
		border: "1px solid #dbe4f0",
		zIndex: 1600,
		opacity: popupOpen ? 1 : 0,
		transform: popupOpen ? "translateY(0)" : "translateY(14px)",
		pointerEvents: popupOpen ? "auto" : "none",
		transition: "all 0.22s ease",
	}) as const;

