import { Box, Button } from "@mui/material";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import TuneIcon from "@mui/icons-material/Tune";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";

/**
 * The two ways into a configuration: let the assistant assign techniques, or
 * assign them yourself.
 *
 * Shared by the tabular and DICOM config pages. They ask the same question of
 * the user and reached it by the same route, so a second copy of eighty lines of
 * gradient would only be a second place for the two to drift apart.
 */
const ConfigEntryButtons = ({
	onOpenAssistant,
	onOpenManual,
}: {
	onOpenAssistant: () => void;
	onOpenManual: () => void;
}) => (
	<Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
		{PRIVACY_ASSISTANT_ENABLED && (
			<Box
				sx={{
					position: "relative",
					display: "inline-flex",
					"&::before": {
						content: '""',
						position: "absolute",
						inset: -4,
						borderRadius: "14px",
						background: "linear-gradient(135deg, #4f46e5, #7c3aed, #2563eb)",
						animation: "pa-pulse 2.4s ease-in-out infinite",
						zIndex: 0,
					},
					"@keyframes pa-pulse": {
						"0%, 100%": { opacity: 0.35, transform: "scale(1)" },
						"50%": { opacity: 0.65, transform: "scale(1.06)" },
					},
				}}
			>
				<Button
					variant="contained"
					size="large"
					startIcon={<AutoFixHighIcon sx={{ fontSize: 22 }} />}
					onClick={onOpenAssistant}
					sx={{
						position: "relative",
						zIndex: 1,
						px: 3,
						py: 1.25,
						background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
						fontSize: "0.95rem",
						fontWeight: 700,
						borderRadius: "10px",
						boxShadow: "0 4px 20px rgba(79,70,229,0.35)",
						textTransform: "none",
						letterSpacing: 0.2,
						"&:hover": {
							background: "linear-gradient(135deg, #4338ca 0%, #6d28d9 100%)",
							boxShadow: "0 6px 28px rgba(79,70,229,0.5)",
							transform: "translateY(-1px)",
						},
						transition: "all 0.2s ease",
					}}
				>
					Privacy Assistant
				</Button>
			</Box>
		)}

		<Button
			variant="outlined"
			size="large"
			startIcon={<TuneIcon />}
			onClick={onOpenManual}
			sx={{
				px: 2.5,
				py: 1.2,
				borderRadius: "10px",
				textTransform: "none",
				fontWeight: 600,
				fontSize: "0.9rem",
				borderColor: "divider",
				color: "text.secondary",
				"&:hover": { borderColor: "primary.main", color: "primary.main" },
			}}
		>
			Manual Config
		</Button>
	</Box>
);

export default ConfigEntryButtons;
