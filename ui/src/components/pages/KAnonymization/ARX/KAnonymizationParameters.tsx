import { Checkboxes } from "mui-rff";
import { FormLabel } from "@mui/material";
import { useContext, useEffect, useRef } from "react";
import {
	FormValuesContext,
	FormControlContext,
} from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import DecimalNumberInput from "@/components/ReusableComponents/NumberInput/DecimalNumberInput";

const KAnonymizationParameters = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const dataType = values?.data_type;
	const initializedDefaultsRef = useRef(false);

	const checkboxData: any = {};

	const handleKChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.k_anonymize.k`, value);
	};

	const handleLChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.k_anonymize.l`, value);
	};

	const handleSuppressionLimitChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.suppression_limit`, value);
	};

	useEffect(() => {
		if (!dataType || initializedDefaultsRef.current) return;
		const currentK = values?.[dataType]?.k_anonymize?.k;
		if (currentK === undefined || currentK === null || currentK === "") {
			form.change(`${dataType}.k_anonymize.k`, 15);
		}

		const currentSuppressionLimit = values?.[dataType]?.suppression_limit;
		if (
			currentSuppressionLimit === undefined ||
			currentSuppressionLimit === null ||
			currentSuppressionLimit === ""
		) {
			form.change(`${dataType}.suppression_limit`, 0.01);
		}
		initializedDefaultsRef.current = true;
	}, [dataType, form, values]);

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
							componentName={`${values?.data_type}.k_anonymize.k`}
							min={1}
							value={
								values?.[`${values.data_type}`]?.k_anonymize?.k
							}
							onChange={handleKChange}
						/>
					</div>
				</InfoIconContainer>
			</div>

			<div className="kMuiInputContainer">
				<FormLabel>L-Diversity</FormLabel>
				<InfoIconContainer
					tooltipText={`
						L-Diversity is a measure of the diversity of the data. It is the minimum number of distinct values for any attribute in the dataset that must be present in any equivalence class.
					`}
				>
					<div className="customNumberInput">
						<NumberInput
							componentName={`${values?.data_type}.k_anonymize.l`}
							min={1}
							value={
								values?.[`${values.data_type}`]?.k_anonymize?.l
							}
							onChange={handleLChange}
						/>
					</div>
				</InfoIconContainer>
			</div>

			<div className="kMuiInputContainer">
				<InfoIconContainer
					tooltipText={`
						If a record is too unique after applying generalization (e.g., a person with a rare combination of attributes like a unique age range and location), it may be suppressed, meaning that quasi-identifiers of this record are marked as * in the output dataset. To decrease the level of generalization, choosing this sets allowed suppression limit to 100%.
					`}
				>
					<Checkboxes
						label="Allow Record Suppression"
						name={`${values.data_type}.allow_record_suppression`}
						required={true}
						data={checkboxData}
					/>
				</InfoIconContainer>
			</div>

			{values?.[`${values.data_type}`]?.allow_record_suppression && (
				<div className="kMuiInputContainer">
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
									values?.[`${values.data_type}`]?.suppression_limit
								}
								onChange={handleSuppressionLimitChange}
								decimalPlaces={5}
							/>
						</div>
					</InfoIconContainer>
				</div>
			)}
		</>
	);
};

export default KAnonymizationParameters;
