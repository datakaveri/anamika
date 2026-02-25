import {
	Box,
	Chip,
	FormControlLabel,
	FormLabel,
	MenuItem,
	Switch,
	Typography,
} from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForEncryption } from "@/utils/getAvailableColumns";

export const Encryption = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	// Get available columns (excluding suppressed and pseudonymized)
	const availableColumns = getAvailableColumnsForEncryption(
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

	const selectedEncryptColumns = values[values.data_type]?.encrypt || [];
	const encryptParams = values[values.data_type]?.encrypt_params || {};
	const base = `${values.data_type}.encrypt_params`;

	const handleFormatPreservingChange = (column: string, checked: boolean) => {
		form.change(`${base}.${column}.format_preserving`, checked);
	};

	return (
		<div className="formComponent">
			<Typography variant="h5">Encryption</Typography>
			<FormLabel>What attributes should be encrypted?</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Encryption is the process of encoding data to prevent unauthorized access. Selected columns will be encrypted using a secure encryption algorithm.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.encrypt`}
					margin="normal"
					renderValue={(selected: string[]) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{checkboxData.map((el: CheckboxData, index) => (
						<MenuItem value={el.value as string} key={index}>
							{el.label}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>

			{selectedEncryptColumns.length > 0 && (
				<Box sx={{ mt: 3 }}>
					<Typography variant="subtitle2" sx={{ mb: 2 }}>
						Per-column options
					</Typography>
					{selectedEncryptColumns.map((column: string) => (
						<Box
							key={column}
							sx={{
								display: "flex",
								alignItems: "center",
								mb: 1,
								p: 1.5,
								border: "1px solid",
								borderColor: "divider",
								borderRadius: 1,
							}}
						>
							<Typography variant="body2" sx={{ minWidth: 120 }}>
								{column}
							</Typography>
							<FormControlLabel
								control={
									<Switch
										checked={encryptParams[column]?.format_preserving ?? false}
										onChange={(e) =>
											handleFormatPreservingChange(column, e.target.checked)
										}
										color="primary"
									/>
								}
								label="Format preserving"
							/>
						</Box>
					))}
				</Box>
			)}
		</div>
	);
};

export default Encryption;
