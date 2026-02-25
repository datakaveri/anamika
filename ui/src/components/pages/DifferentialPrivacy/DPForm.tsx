import { Select, TextField } from "mui-rff";
import { useContext, useEffect } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages";
import { Box, CardHeader, FormLabel, MenuItem } from "@mui/material";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import { Field } from "react-final-form";
import "../styles.scss";

const DPForm = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const dataType = values?.data_type || "";
	const datasetColumns = useSelector(getDatasetColumns);

	useEffect(() => {
		if (dataType && values?.[dataType]?.query === undefined) {
			form.change(`${dataType}.query`, "mean");
		}
	}, [dataType, form, values]);
	const columnTypes = useSelector(getDatasetColumnTypes);

	const level = values?.[dataType]?.level || "item";
	const query = values?.[dataType]?.query || "mean";
	const attribute = values?.[dataType]?.attribute || "";
	const showBinWidth =
		query === "histogram" && attribute && columnTypes[attribute] === "int";

	return (
		<>
			<div className="formComponent">
				<Box sx={{ "& > *": { marginBottom: "16px" } }}>
					<FormLabel>Query type</FormLabel>
					<Select
						name={`${dataType}.query`}
						margin="normal"
						fullWidth
					>
						<MenuItem value="mean">Mean</MenuItem>
						<MenuItem value="histogram">Histogram</MenuItem>
					</Select>

					{level === "user" && (
						<>
							<FormLabel>User column</FormLabel>
							<Select
								name={`${dataType}.user_column`}
								margin="normal"
								fullWidth
							>
								{datasetColumns.map((col) => (
									<MenuItem key={col} value={col}>
										{col}
									</MenuItem>
								))}
							</Select>
						</>
					)}

					<FormLabel>Attribute</FormLabel>
					<Select
						name={`${dataType}.attribute`}
						margin="normal"
						fullWidth
					>
						{datasetColumns.map((col) => (
							<MenuItem key={col} value={col}>
								{col}
							</MenuItem>
						))}
					</Select>

					{showBinWidth && (
						<>
							<FormLabel>Bin width</FormLabel>
							<InfoIconContainer
								tooltipText="Integer bin width for histogram (0 to infinity)"
							>
								<Field name={`${dataType}.bin_width`}>
									{({ input }) => (
										<NumberInput
											value={input.value ?? 1}
											onChange={(_e, val) => input.onChange(val)}
											min={0}
										/>
									)}
								</Field>
							</InfoIconContainer>
						</>
					)}

					<FormLabel>Epsilon</FormLabel>
					<InfoIconContainer
						tooltipText="Privacy budget: higher values allow more accuracy but less privacy"
					>
						<TextField
							name={`${dataType}.epsilon`}
							type="number"
							fullWidth
							margin="normal"
							inputProps={{
								min: 0,
								max: 100,
								step: 0.01,
							}}
							placeholder="e.g. 0.1"
						/>
					</InfoIconContainer>

					<FormLabel>Min value</FormLabel>
					<TextField
						name={`${dataType}.min_value`}
						type="number"
						fullWidth
						margin="normal"
						inputProps={{ step: "any" }}
						placeholder="e.g. 0"
					/>

					<FormLabel>Max value</FormLabel>
					<TextField
						name={`${dataType}.max_value`}
						type="number"
						fullWidth
						margin="normal"
						inputProps={{ step: "any" }}
						placeholder="e.g. 100"
					/>
				</Box>
			</div>
		</>
	);
};

export default DPForm;
