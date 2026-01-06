import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForMasking } from "@/utils/getAvailableColumns";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";

export const Masking = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: any[] = [];

	const availableColumns = getAvailableColumnsForMasking(
		datasetColumns,
		values,
		values.data_type
	);

	availableColumns.forEach((col) => {
		checkboxData.push({
			label: col,
			value: col,
		});
	});

	const selectedMaskingColumns =
		values[values.data_type]?.masking || [];

	const handleStartDigitsChange = (column: string) => (_event: any, value: any) => {
		form.change(`${values.data_type}.masking_params.${column}.start_digits`, value);
	};

	const handleEndDigitsChange = (column: string) => (_event: any, value: any) => {
		form.change(`${values.data_type}.masking_params.${column}.end_digits`, value);
	};

	return (
		<div className="formComponent">
			<Typography variant="h5">Masking</Typography>
			<FormLabel>
				What attributes should be masked?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Masking replaces sensitive data characters with symbols while preserving the format. Selected columns will have their characters replaced based on the masking parameters you configure.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.masking`}
					formControlProps={{ margin: "normal" }}
					renderValue={(selected: any) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{checkboxData.map((el: any, index) => (
						<MenuItem value={el.value} key={index}>
							{el.label}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>

			{selectedMaskingColumns.length > 0 && (
				<Box sx={{ mt: 3 }}>
					{selectedMaskingColumns.map((column: string, index: number) => (
						<Box
							key={index}
							sx={{
								mt: 2,
								display: "flex",
								alignItems: "center",
								width: "100%",
								gap: 2,
							}}
						>
							<Typography 
								variant="h6" 
								sx={{ 
									minWidth: "250px",
									maxWidth: "250px",
									textAlign: "left",
									overflow: "hidden",
									textOverflow: "ellipsis",
								}}
							>
								{column}
							</Typography>
							<FormLabel sx={{ minWidth: "130px", textAlign: "right" }}>
								Start Digits:
							</FormLabel>
							<Box sx={{ width: "130px" }}>
								<NumberInput
									componentName={`${values.data_type}.masking_params.${column}.start_digits`}
									value={values[values.data_type]?.masking_params?.[column]?.start_digits}
									min={0}
									onChange={handleStartDigitsChange(column)}
								/>
							</Box>
							<FormLabel sx={{ minWidth: "130px", textAlign: "right", ml: 1 }}>
								End Digits:
							</FormLabel>
							<Box sx={{ width: "130px" }}>
								<NumberInput
									componentName={`${values.data_type}.masking_params.${column}.end_digits`}
									value={values[values.data_type]?.masking_params?.[column]?.end_digits}
									min={0}
									onChange={handleEndDigitsChange(column)}
								/>
							</Box>
							<FormLabel sx={{ minWidth: "130px", textAlign: "right", ml: 1 }}>
								Masking Character:
							</FormLabel>
							<TextField
								required={true}
								name={`${values.data_type}.masking_params.${column}.masking_character`}
								type="text"
								inputProps={{ maxLength: 1 }}
								sx={{ width: "130px" }}
							/>
						</Box>
					))}
				</Box>
			)}
		</div>
	);
};

export default Masking;
