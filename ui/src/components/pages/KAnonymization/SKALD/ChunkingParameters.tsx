import { TextField } from "mui-rff";
import { Typography, Box, FormLabel, Checkbox, FormControlLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import { useSelector } from "react-redux";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";

const ChunkingParameters = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const columnTypes = useSelector(getDatasetColumnTypes);

	const selectedQuasiIdentifiers =
		values[values.data_type]?.quasi_identifiers || [];

	// Filter to show only numerical columns (int or float)
	const numericalQuasiIdentifiers = selectedQuasiIdentifiers.filter(
		(option: string) => {
			const type = columnTypes[option];
			return type === "int" || type === "float";
		}
	);

	const handleEncodeChange = (option: string, checked: boolean) => {
		form.change(`${values.data_type}.numerical.${option}.encode`, checked);
	};

	return (
		<>
			{numericalQuasiIdentifiers.map((option: string, index: number) => {
				const columnType = columnTypes[option];
				const isFloat = columnType === "float";
				const encodeValue = values[values.data_type]?.numerical?.[option]?.encode || isFloat;

				return (
					<Box
						key={index}
						sx={{
							mt: 2,
							display: "flex",
							justifyContent: "space-around",
							alignItems: "center",
							width: "90%",
						}}
					>
						<Typography variant="h6" sx={{ flex: 0.5 }}>
							{option}
						</Typography>
						<FormLabel sx={{ flex: 1.3 }}>
							Size for {option}
						</FormLabel>
						<TextField
							required={true}
							name={`${values.data_type}.size.${option}`}
							type="number"
							sx={{ flex: 1, mr: 2 }}
						/>
					<Box sx={{ flex: 1, ml: 2, display: 'flex', alignItems: 'center' }}>
						<FormControlLabel
							control={
								<Checkbox
									checked={encodeValue}
									onChange={(e) => handleEncodeChange(option, e.target.checked)}
									disabled={isFloat}
								/>
							}
							label="Encode"
						/>
					</Box>
					</Box>
				);
			})}
		</>
	);
};

export default ChunkingParameters;
