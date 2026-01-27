import { Typography } from "@mui/material";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import ChunkingParameters from "./ChunkingParameters";
import SKALDAnonymizationParameters from "./SKALDAnonymizationParameters";
import "./SKALD.scss";

const SKALD = () => {

	return (
		<>
			<div className="formComponent">
				<Typography variant="h5">
					K-Anonymized Release (SKALD)
				</Typography>

				<QuasiIdentifierSelector />

				<ChunkingParameters />

				<br />

				<SKALDAnonymizationParameters />
			</div>
		</>
	);
};

export default SKALD;
