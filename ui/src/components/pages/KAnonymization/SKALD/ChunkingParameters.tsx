import { Typography, Box, FormLabel } from "@mui/material";
import { useContext, useEffect } from "react";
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
	const dataType = values?.data_type;
	const numericTypes = new Set(["int", "float", "integer", "double", "number"]);
	const numericalQuasiIdentifiers = selectedQuasiIdentifiers.filter(
		(option: string) => numericTypes.has((columnTypes?.[option] || "").toLowerCase()),
	);

	useEffect(() => {
		if (!dataType || !Array.isArray(numericalQuasiIdentifiers)) return;
		numericalQuasiIdentifiers.forEach((option: string) => {
			const currentSize = values?.[dataType]?.size?.[option];
			if (currentSize === undefined || currentSize === null || currentSize === "") {
				form.change(
					`${dataType}.size.${option}`,
					option === "PIN Code" ? 10 : 2,
				);
			}
		});
	}, [dataType, form, numericalQuasiIdentifiers, values]);

	const handleSizeChange = (option: string) => {
		return (_event: any, value: any) => {
			form.change(`${values.data_type}.size.${option}`, value);
		};
	};

	return (
		<>
			{numericalQuasiIdentifiers.map((option: string, index: number) => {
				const sizeValue = values[values.data_type]?.size?.[option];

				return (
					<Box key={index} className="skald-chunking-row">
						<Typography variant="h6" className="skald-chunking-column-name">
							{option}
						</Typography>

						<Box className="skald-chunking-size-group">
							<FormLabel className="skald-chunking-size-label">Size</FormLabel>
							<Box className="skald-chunking-size-input-wrapper">
								<NumberInput
									componentName={`${values.data_type}.size.${option}`}
									value={sizeValue}
									min={1}
									onChange={handleSizeChange(option)}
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
