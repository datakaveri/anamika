import { Box, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import NoAccountsIcon from "@mui/icons-material/NoAccounts";
import { choiceArrowsSvgStyle, choiceSectionSx } from "./optionPage.styles";

type OptionChoiceSectionProps = {
	onAnonymisation: () => void;
	onDifferentialPrivacy: () => void;
};

const OptionChoiceSection = ({
	onAnonymisation,
	onDifferentialPrivacy,
}: OptionChoiceSectionProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	return (
		<>
			<Box textAlign="center" mb={4}>
				<Typography variant="h5" fontWeight="bold" sx={{ color: isDark ? "text.primary" : "#1e3a8a" }}>
					Choose a{" "}
					<Box component="span" sx={{ color: "#f59e0b" }}>
						De-identification{" "}
					</Box>
					Technique
				</Typography>
			</Box>

			<Box sx={choiceSectionSx}>
				<svg
					style={choiceArrowsSvgStyle}
					viewBox="0 0 1260 70"
					preserveAspectRatio="none"
				>
					<defs>
						<marker
							id="headingArrow"
							markerWidth="10"
							markerHeight="10"
							refX="6"
							refY="3"
							orient="auto"
							markerUnits="strokeWidth"
						>
							<path d="M0,0 L0,6 L9,3 z" fill="#64748b" />
						</marker>
					</defs>
					<line x1="630" y1="27" x2="630" y2="46" stroke="#64748b" strokeWidth="2.2" />
					<polyline
						points="630,46 409,46 409,70"
						fill="none"
						stroke="#64748b"
						strokeWidth="2.2"
						markerEnd="url(#headingArrow)"
					/>
					<polyline
						points="630,46 890,46 890,70"
						fill="none"
						stroke="#64748b"
						strokeWidth="2.2"
						markerEnd="url(#headingArrow)"
					/>
				</svg>
				<CustomButton
					className="arch-choice-btn"
					startIcon={<NoAccountsIcon />}
					onClick={onAnonymisation}
				>
					Anonymisation
				</CustomButton>
				<CustomButton
					className="arch-choice-btn"
					startIcon={<AdminPanelSettingsIcon />}
					onClick={onDifferentialPrivacy}
				>
					Differential Privacy
				</CustomButton>
			</Box>
		</>
	);
};

export default OptionChoiceSection;

