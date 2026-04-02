import { Box, Typography } from "@mui/material";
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
					<ChunkingParameters />
					<br />
					<SKALDAnonymizationParameters />
				</Box>
			</div>
		</>
	);
};

export default SKALD;
