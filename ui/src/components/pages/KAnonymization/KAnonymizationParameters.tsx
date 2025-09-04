import { Checkboxes } from "mui-rff";
import { FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import DecimalNumberInput from "@/components/ReusableComponents/NumberInput/DecimalNumberInput";

interface KAnonymizationParametersProps {
	isChunkingSelected: boolean;
}

const KAnonymizationParameters = ({ isChunkingSelected }: KAnonymizationParametersProps) => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const checkboxData: any = {};

	const handleKChange = (_event: any, value: any) => {
		form.change(`${values.data_type}.k_anonymize.k`, value);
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
						Privacy parameter for K-anonymization,higher k higher the privacy and lower the utility
					`}
				>
					{!isChunkingSelected ? (
						<div className="customNumberInput">
							<NumberInput
								componentName={`${values?.data_type}.k_anonymize.k`}
								min={1}
								value={
									values?.[`${values.data_type}`]?.k_anonymize?.k || 1
								}
								onChange={handleKChange}
							/>
						</div>
					) : (
						<div className="customNumberInput">
							<NumberInput
								componentName={`${values?.data_type}.k`}
								min={1}
								value={values?.[`${values.data_type}`]?.k}
								onChange={handleKChange}
							/>
						</div>
					)}
				</InfoIconContainer>
			</div>

			{isChunkingSelected && (
				<div className="kMuiInputContainer">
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
								max={values?.[`${values.data_type}`]?.k_anonymize?.k}
								value={values?.[`${values.data_type}`]?.l_diversity?.l}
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
								value={values?.[`${values.data_type}`]?.suppression_limit}
								onChange={handleSuppressionLimitChange}
								decimalPlaces={5}
							/>
						</div>
					</InfoIconContainer>
				</div>
			)}

			{!isChunkingSelected && (
				<div className="kMuiInputContainer">
					<InfoIconContainer
						tooltipText={`
							If a record is too unique after applying generalization (e.g., a person with a rare combination of attributes like a unique age range and location), it may be suppressed, meaning that quasi-idenntifiers of this  record are marked as * in the output dataset. to decrease the level of generalization,choosing this sets allowed suppression limit to 100%.
						`}
					>
						<Checkboxes
							label="	Allow Record Suppression"
							name={`${values.data_type}.allow_record_suppression`}
							required={true}
							data={checkboxData}
						/>
					</InfoIconContainer>
				</div>
			)}
		</>
	);
};

export default KAnonymizationParameters;
