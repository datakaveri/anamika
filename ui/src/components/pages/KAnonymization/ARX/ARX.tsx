import { Typography } from "@mui/material";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import GeneralizationParameters from "./GeneralizationParameters";
import KAnonymizationParameters from "./KAnonymizationParameters";
import SensitiveParameters from "./SensitiveParameters";

const ARX = () => {
	return (
		<div className="formComponent">
			<Typography variant="h5">K-Anonymized Release (ARX)</Typography>

			<QuasiIdentifierSelector />

			<GeneralizationParameters />

			<SensitiveParameters />

			<br />

			<KAnonymizationParameters />
		</div>
	);
};

export default ARX;
