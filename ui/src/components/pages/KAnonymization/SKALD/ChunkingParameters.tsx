import { Typography, Box, FormLabel, Checkbox, FormControlLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import { useSelector } from "react-redux";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";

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

	const handleScalingChange = (option: string, checked: boolean) => {
		form.change(`${values.data_type}.numerical.${option}.scale`, checked);
		if (!checked) {
			form.change(`${values.data_type}.numerical.${option}.s`, undefined);
		}
	};

	const handleScalingFactorChange = (option: string, scaleEnabled: boolean) => {
		return (_event: any, value: any) => {
			if (scaleEnabled) {
				form.change(`${values.data_type}.numerical.${option}.s`, value);
			}
		};
	};

	const handleSizeChange = (option: string) => {
		return (_event: any, value: any) => {
			form.change(`${values.data_type}.size.${option}`, value);
		};
	};

	return (
		<>
			{numericalQuasiIdentifiers.map((option: string, index: number) => {
				const columnType = columnTypes[option];
				const isFloat = columnType === "float";
				const encodeValue = values[values.data_type]?.numerical?.[option]?.encode ?? isFloat;
				const scaleValue = values[values.data_type]?.numerical?.[option]?.scale ?? false;
				const scalingFactor = values[values.data_type]?.numerical?.[option]?.s;
				const sizeValue = values[values.data_type]?.size?.[option];

				return (
					<Box key={index} className="skald-chunking-row">
						<Typography variant="h6" className="skald-chunking-column-name">
							{option}
						</Typography>
						
						<FormControlLabel
							control={
								<Checkbox
									checked={encodeValue}
									onChange={(e) => handleEncodeChange(option, e.target.checked)}
									disabled={isFloat}
								/>
							}
							label="Encode"
							className="skald-chunking-encode-label"
						/>

						<Box className="skald-chunking-size-group">
							<FormLabel className="skald-chunking-size-label">Size</FormLabel>
							<Box className="skald-chunking-size-input-wrapper">
								<NumberInput
									componentName={`${values.data_type}.size.${option}`}
									value={sizeValue ?? 2}
									min={1}
									onChange={handleSizeChange(option)}
								/>
							</Box>
						</Box>

						<FormControlLabel
							control={
								<Checkbox
									checked={scaleValue}
									onChange={(e) => handleScalingChange(option, e.target.checked)}
								/>
							}
							label="Scaling"
							className="skald-chunking-scaling-label"
						/>

						<Box className="skald-chunking-scaling-factor-group">
							<FormLabel className="skald-chunking-scaling-factor-label">Scaling Factor</FormLabel>
							<Box 
								className={`skald-chunking-scaling-factor-input-wrapper ${scaleValue ? 'skald-chunking-scaling-factor-enabled' : 'skald-chunking-scaling-factor-disabled'}`}
							>
								<NumberInput
									componentName={`${values.data_type}.numerical.${option}.s`}
									value={scalingFactor ?? 0}
									onChange={handleScalingFactorChange(option, scaleValue)}
								/>
							</Box>
						</Box>
					</Box>
				);
			})}
		</>
	);
};

export default ChunkingParameters;
