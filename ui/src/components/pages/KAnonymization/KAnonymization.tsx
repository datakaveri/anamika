import { Suppression } from "./Suppression";
import Pseudonymization from "./Pseudonymization";
import Generalization from "./Generalization";
import { CardHeader, FormLabel, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext } from "react";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";

const KAnonymization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const handleChunkChange = (value: any) => {
		form.change(`${values.data_type}.chunking.number_of_chunks`, value);
	};

	return (
		<>
			<CardHeader title={"K-Anonymization"} />
			<br />
			<div className="formComponent">
				{values.operations.includes("chunking") && (
					<>
						<Typography variant="h5"> Chunking </Typography>
						<FormLabel>Number of Chunks:</FormLabel>
						<NumberInput
							componentName={`${values?.data_type}.chunking.number_of_chunks`}
							value={
								values?.[`${values.data_type}`]?.chunking
									?.number_of_chunks
							}
							onChange={handleChunkChange}
						/>
					</>
				)}
			</div>
			<Suppression />
			<Pseudonymization />
			<Generalization />
		</>
	);
};

export default KAnonymization;
