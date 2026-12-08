import { Box, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import NoAccountsIcon from "@mui/icons-material/NoAccounts";
import QueryStatsIcon from "@mui/icons-material/QueryStats";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import {
	choiceBoxSx,
	choiceBulletListSx,
	choiceGridSx,
	choiceIconWrapSx,
} from "./optionPage.styles";

type OptionChoiceSectionProps = {
	onAnonymisation: () => void;
	onDifferentialPrivacy: () => void;
};

const ACCENT_ANONYMISATION = "#2563eb";
const ACCENT_DP = "#0b7f66";

const CHOICES = [
	{
		id: "anonymisation",
		icon: <NoAccountsIcon />,
		accent: ACCENT_ANONYMISATION,
		title: "Anonymise Raw Datasets",
		description:
			"De-identify sensitive datasets record by record — mask, hash, suppress or generalise identifying fields while keeping the data usable for analysis.",
		bullets: [
			"Masking, hashing & pseudonymisation of identifiers",
			"K-anonymisation & format-preserving encryption",
			"Runs inside an attested secure enclave",
			"Best for sharing usable, row-level datasets",
		],
		buttonLabel: "Proceed with Anonymisation",
	},
	{
		id: "differential-privacy",
		icon: <QueryStatsIcon />,
		accent: ACCENT_DP,
		title: "Anonymise Dataset Statistics",
		description:
			"Release safe aggregate insights — counts, means, histograms — by adding calibrated statistical noise, so no single record can ever be identified from the output.",
		bullets: [
			"Noised counts, means & histograms per query",
			"Epsilon-controlled privacy budget",
			"Runs inside an attested secure enclave",
			"Best for safe aggregate statistics & analytics",
		],
		buttonLabel: "Proceed with Differential Privacy",
	},
] as const;

const OptionChoiceSection = ({
	onAnonymisation,
	onDifferentialPrivacy,
}: OptionChoiceSectionProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const handlers: Record<(typeof CHOICES)[number]["id"], () => void> = {
		anonymisation: onAnonymisation,
		"differential-privacy": onDifferentialPrivacy,
	};

	return (
		<>
			<Box mb={5}>
				<Typography
					variant="h4"
					fontWeight="bold"
					sx={{ color: isDark ? "text.primary" : "#1e3a8a" }}
				>
					How do you want to protect your data?
				</Typography>
			</Box>

			<Box sx={choiceGridSx}>
				{CHOICES.map((choice) => (
					<Box key={choice.id} sx={choiceBoxSx(isDark, choice.accent)}>
						<Box sx={choiceIconWrapSx(choice.accent)}>
							{choice.icon}
						</Box>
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
										color: isDark
											? "text.secondary"
											: "#334155",
									}}
								>
									<CheckCircleOutlineIcon
										sx={{
											fontSize: 20,
											mt: "1px",
											color: choice.accent,
										}}
									/>
									<Typography component="span">
										{bullet}
									</Typography>
								</Box>
							))}
						</Box>
						<Box mt={4} textAlign="center">
							<CustomButton
								className="wizard-cta-btn"
								onClick={handlers[choice.id]}
								color={choice.accent}
							>
								{choice.buttonLabel}
							</CustomButton>
						</Box>
					</Box>
				))}
			</Box>
		</>
	);
};

export default OptionChoiceSection;
