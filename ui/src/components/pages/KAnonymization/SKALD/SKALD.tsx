import { Typography, FormLabel } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext } from "react";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import ChunkingParameters from "./ChunkingParameters";
import SKALDAnonymizationParameters from "./SKALDAnonymizationParameters";

const SKALD = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const handleChunkChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.number_of_chunks`, value);
	};

	return (
		<>
			<div className="formComponent">
				<Typography variant="h5">Chunking</Typography>
				<FormLabel>Number of Chunks:</FormLabel>
				<NumberInput
					componentName={`${values?.data_type}.number_of_chunks`}
					value={values?.[`${values.data_type}`]?.number_of_chunks}
					onChange={handleChunkChange}
				/>
			</div>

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
