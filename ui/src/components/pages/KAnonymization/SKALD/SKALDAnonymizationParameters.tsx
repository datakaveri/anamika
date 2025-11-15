import { Select } from "mui-rff";
import { FormLabel, MenuItem } from "@mui/material";
import { useContext } from "react";
import {
	FormValuesContext,
	FormControlContext,
} from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import DecimalNumberInput from "@/components/ReusableComponents/NumberInput/DecimalNumberInput";
import { SENSITIVE_PARAMETER_OPTIONS } from "../constants";

const SKALDAnonymizationParameters = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const handleKChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.k`, value);
	};

	const handleLChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.l_diversity.l`, value);
	};

	const handleSuppressionLimitChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.suppression_limit`, value);
	};

	return (
		<>
			<div className="kMuiInputContainer">
				<FormLabel>K</FormLabel>
				<InfoIconContainer
					tooltipText={`
						Privacy parameter for K-anonymization, higher k means higher privacy and lower utility.
					`}
				>
					<div className="customNumberInput">
						<NumberInput
							componentName={`${values?.data_type}.k`}
							min={1}
							value={values?.[`${values.data_type}`]?.k}
							onChange={handleKChange}
						/>
					</div>
				</InfoIconContainer>
			</div>

			<div className="kMuiInputContainer">
				<FormLabel>Select Sensitive Parameter</FormLabel>
				<InfoIconContainer
					tooltipText={`
						Sensitive parameter is the attribute that is used to identify the sensitive data.
					`}
				>
					<Select
						required={true}
						name={`${values.data_type}.sensitive_parameter`}
						formControlProps={{ margin: "normal" }}
					>
						{SENSITIVE_PARAMETER_OPTIONS.map((el: any, index) => (
							<MenuItem value={el} key={index}>
								{el}
							</MenuItem>
						))}
					</Select>
				</InfoIconContainer>

				<FormLabel>L-Diversity</FormLabel>
				<InfoIconContainer
					tooltipText={`
						L-Diversity is a measure of the diversity of the data. It is the minimum number of distinct values for any attribute in the dataset that must be present in any equivalence class.
					`}
				>
					<div className="customNumberInput">
						<NumberInput
							componentName={`${values?.data_type}.l_diversity.l`}
							min={1}
							max={values?.[`${values.data_type}`]?.k}
							value={
								values?.[`${values.data_type}`]?.l_diversity?.l
							}
							onChange={handleLChange}
						/>
					</div>
				</InfoIconContainer>

				<br />

				<FormLabel>Suppression Limit</FormLabel>
				<InfoIconContainer
					tooltipText={`
						Maximum percentage of records that can be suppressed during the anonymization process when using chunking.
					`}
				>
					<div className="customNumberInput">
						<DecimalNumberInput
							componentName={`${values?.data_type}.suppression_limit`}
							min={0}
							max={1}
							step={0.01}
							value={
								values?.[`${values.data_type}`]
									?.suppression_limit
							}
							onChange={handleSuppressionLimitChange}
							decimalPlaces={5}
						/>
					</div>
				</InfoIconContainer>
			</div>
		</>
	);
};

export default SKALDAnonymizationParameters;
