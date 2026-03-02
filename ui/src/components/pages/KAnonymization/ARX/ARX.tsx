import { Box, Typography } from "@mui/material";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import GeneralizationParameters from "./GeneralizationParameters";
import KAnonymizationParameters from "./KAnonymizationParameters";
import SensitiveParameters from "./SensitiveParameters";

const ARX = () => {
	return (
		<div className="formComponent">
			<Typography variant="h5">K-Anonymized Release (ARX)</Typography>

			<Box
				sx={{
					mt: 2,
					p: 2,
					border: "2px solid #90caf9",
					borderRadius: 2,
					backgroundColor: "#f3f8ff",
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
