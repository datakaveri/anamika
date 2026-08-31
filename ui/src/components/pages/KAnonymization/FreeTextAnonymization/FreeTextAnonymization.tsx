import { Alert, Box, Chip, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForFreeTextAnonymization } from "@/utils/getAvailableColumns";

export const FreeTextAnonymization = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	const availableColumns = getAvailableColumnsForFreeTextAnonymization(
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

	return (
		<div className="formComponent">
			<Typography variant="h5">Free Text Anonymization</Typography>
			<Alert severity="info" sx={{ mb: 2 }}>
				Use this for anonymising free-text columns like remarks, descriptions or
				narratives — where identifying details (names, addresses, etc.) can appear
				anywhere inside a sentence rather than as a whole-column value.
			</Alert>
			<InfoIconContainer
				label="Free text attributes"
				tooltipText={`
					Scans the selected columns for identifying information embedded within free-flowing text and redacts it, while leaving the surrounding text intact.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.free_text_anonymization`}
					margin="dense"
					renderValue={(selected: any) => (
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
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
		</div>
	);
};

export default FreeTextAnonymization;
