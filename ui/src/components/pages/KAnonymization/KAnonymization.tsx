import { Suppression } from "./Suppression";
import Pseudonymization from "./Pseudonymization";
import { CardHeader, FormLabel, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext } from "react";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import GeneralizationParameters from "./GeneralizationParameters";
import ChunkingParameters from "./ChunkingParameters";
import KAnonymizationParameters from "./KAnonymizationParameters";

const KAnonymization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const handleChunkChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.number_of_chunks`, value);
	};
	const isChunkingSelected = values.operations.includes("chunking");

	return (
		<>
			<CardHeader title={"K-Anonymization"} />

			<br />

			<div className="formComponent">
				{values.operations?.includes("chunking") && (
					<>
						<Typography variant="h5"> Chunking </Typography>
						<FormLabel>Number of Chunks:</FormLabel>
						<NumberInput
							componentName={`${values?.data_type}.number_of_chunks`}
							value={
								values?.[`${values.data_type}`]?.number_of_chunks
							}
							onChange={handleChunkChange}
						/>
					</>
				)}
			</div>
			
			{values.operations?.includes("suppress") && (
			<Suppression />
			)}

			{values.operations?.includes("pseudonymize") && (
				<Pseudonymization />
			)}

			{/* Generalization and Chunking */}
			<div className="formComponent">
				<Typography variant="h5">K-Anonymized Release</Typography>
				
				<QuasiIdentifierSelector isChunkingSelected={isChunkingSelected} />
				
				{!isChunkingSelected ? (
					<GeneralizationParameters />
				) : (
					<ChunkingParameters />
				)}
				
				<br />
				
				<KAnonymizationParameters isChunkingSelected={isChunkingSelected} />
			</div>
			
			<Summary />
		</>
	);
};

export default KAnonymization;
