import { Box, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import GeneralizationParameters from "./GeneralizationParameters";
import KAnonymizationParameters from "./KAnonymizationParameters";
import SensitiveParameters from "./SensitiveParameters";

const ARX = () => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	return (
		<div className="formComponent">
			<Typography variant="h5">K-Anonymized Release (ARX)</Typography>

			<Box
				sx={{
					mt: 2,
					p: 2,
					border: isDark ? "2px solid rgba(45,212,167,0.35)" : "2px solid #90caf9",
					borderRadius: 2,
					backgroundColor: isDark ? "rgba(14,20,32,0.55)" : "#f3f8ff",
				}}
			>
				<Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
					K-anonymity Parameters
				</Typography>
				<QuasiIdentifierSelector />
				<GeneralizationParameters />
				<SensitiveParameters />
				<br />
				<KAnonymizationParameters />
			</Box>
		</div>
	);
};

export default ARX;
