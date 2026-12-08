import { Box, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import TuneIcon from "@mui/icons-material/Tune";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";
import {
	choiceBoxSx,
	choiceBulletListSx,
	choiceGridSx,
	choiceIconWrapSx,
} from "@/components/pages/OptionPage/optionPage.styles";

/**
 * The two ways into a configuration: let the assistant assign techniques, or
 * assign them yourself.
 *
 * Built from the same card styles as the technique chooser on the Option page.
 * These are the same kind of decision — a fork the user takes once, with real
 * consequences for the rest of the wizard — and presenting one as two buttons
 * and the other as two illustrated cards made them look like different weights
 * of choice than they are.
 *
 * Shared by the tabular and DICOM config pages. They ask the same question of
 * the user and reached it by the same route, so a second copy would only be a
 * second place for the two to drift apart.
 */

const ACCENT_ASSISTANT = "#4f46e5";
const ACCENT_MANUAL = "#0f766e";

const ConfigEntryButtons = ({
	onOpenAssistant,
	onOpenManual,
}: {
	onOpenAssistant: () => void;
	onOpenManual: () => void;
}) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const choices = [
		...(PRIVACY_ASSISTANT_ENABLED
			? [
					{
						id: "assistant",
						icon: <AutoFixHighIcon />,
						accent: ACCENT_ASSISTANT,
						featured: true,
						title: "Use Privacy Assistant",
						description:
							"Have the assistant read your columns and propose a technique for each one, with the reasoning behind every suggestion — then adjust anything you disagree with.",
						bullets: [
							"Detects identifiers, quasi-identifiers & sensitive attributes",
							"Suggests a technique per column, with its reasoning",
							"Ask follow-up questions and override any suggestion",
							"Fastest way to a working configuration",
						],
						buttonLabel: "Use Privacy Assistant",
						onClick: onOpenAssistant,
					},
			  ]
			: []),
		{
			id: "manual",
			icon: <TuneIcon />,
			accent: ACCENT_MANUAL,
			featured: false,
			title: "Configure it Manually",
			description:
				"Pick the techniques yourself and assign the columns to each one. Nothing is decided for you, and every field on the configuration page starts empty.",
			bullets: [
				"Choose exactly which techniques run",
				"Assign every column by hand",
				"No analysis of your data is performed",
				"Best when you already know your schema",
			],
			buttonLabel: "Manual Config",
			onClick: onOpenManual,
		},
	];

	return (
		<Box sx={choiceGridSx}>
			{choices.map((choice) => (
				<Box
					key={choice.id}
					sx={{
						...choiceBoxSx(isDark, choice.accent),
						/*
						 * The recommended route carries the highlight the button used to:
						 * a live gradient ring around the whole card rather than around a
						 * button inside it. ::before is already spoken for by the card's
						 * corner spot-glow, so this rides on ::after.
						 */
						...(choice.featured && {
							borderColor: `${choice.accent}80`,
							// The glow rides on the card's own box-shadow: `overflow:
							// hidden` clips descendants, so a shadow on the ::after ring
							// would be cut off at the card edge and never seen.
							animation: "pa-card-glow 2.4s ease-in-out infinite",
							"@keyframes pa-card-glow": {
								"0%, 100%": { boxShadow: "0 12px 30px rgba(15, 23, 42, 0.10)" },
								"50%": {
									boxShadow: `0 12px 30px rgba(15, 23, 42, 0.10), 0 0 28px 2px ${choice.accent}55`,
								},
							},
							"&::after": {
								content: '""',
								position: "absolute",
								inset: 0,
								borderRadius: "20px",
								border: `2px solid ${choice.accent}`,
								animation: "pa-card-ring 2.4s ease-in-out infinite",
								pointerEvents: "none",
							},
							"@keyframes pa-card-ring": {
								"0%, 100%": { opacity: 0.4 },
								"50%": { opacity: 1 },
							},
						}),
					}}
				>
					<Box sx={choiceIconWrapSx(choice.accent)}>{choice.icon}</Box>
					<Typography
						variant="h5"
						fontWeight={700}
						sx={{ color: isDark ? "text.primary" : "#0f172a" }}
					>
						{choice.title}
					</Typography>
					<Typography
						sx={{
							mt: 1.5,
							color: isDark ? "text.secondary" : "#475569",
							lineHeight: 1.6,
						}}
					>
						{choice.description}
					</Typography>
					<Box component="ul" sx={choiceBulletListSx}>
						{choice.bullets.map((bullet) => (
							<Box
								component="li"
								key={bullet}
								sx={{
									display: "flex",
									alignItems: "flex-start",
									gap: "10px",
									color: isDark ? "text.secondary" : "#334155",
								}}
							>
								<CheckCircleOutlineIcon
									sx={{ fontSize: 20, mt: "1px", color: choice.accent }}
								/>
								<Typography component="span">{bullet}</Typography>
							</Box>
						))}
					</Box>
					<Box mt={4} textAlign="center">
						<CustomButton
							className="wizard-cta-btn"
							onClick={choice.onClick}
							color={choice.accent}
						>
							{choice.buttonLabel}
						</CustomButton>
					</Box>
				</Box>
			))}
		</Box>
	);
};

export default ConfigEntryButtons;
