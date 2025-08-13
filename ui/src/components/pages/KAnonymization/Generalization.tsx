//@ts-nocheck
import { Checkboxes, Select } from "mui-rff";
import { TextField } from "mui-rff";
import { MenuItem, Typography, Box, Chip, FormLabel } from "@mui/material";
import "../styles.scss";
import { useContext } from "react";
import {
	FormControlContext,
	FormValuesContext,
} from "@/components/pages/index";
import Summary from "@/components/pages/Summary/Summary";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import {
	spatioTemporalSuppressionDropdownOptions,
	medicalSuppressionDropdownOptions,
} from "@/constants/dropdownOptions";
import { Field } from "react-final-form";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import DecimalNumberInput from "@/components/ReusableComponents/NumberInput/DecimalNumberInput";

const Generalization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const checkboxData: any = {};

	let medicalGeneralizationOptions = ["Height", "Weight", "Age", "PIN Code"];

	let spatioTemporalGeneralizationOptions = [
		"last_stop_id",
		"trip_delay",
		"trip_id",
		"speed",
	];

	let chunkingMedicalQuasiIdentifiers = [
		"Blood Group",
		"Age",
		"BMI",
		"PIN Code",
	];

	const chunkingTypeMapping = {
		Age: "int",
		BMI: "float",
		"PIN Code": "int",
	};

	const handleKChange = (_event, value: any) => {
		form.change(`${values.data_type}.k_anonymize.k`, value);
	};

	const handleKChunkingChange = (_event, value: any) => {
		form.change(`${values.data_type}.k`, value);
	};

	const handleLChange = (_event, value: any) => {
		form.change(`${values.data_type}.l_diversity.l`, value);
	};

	const handleTChange = (_event, value: any) => {
		form.change(`${values.data_type}.t_closeness.t`, value);
	};

	const handleSuppressionLimitChange = (_event, value: any) => {
		form.change(`${values.data_type}.suppression_limit`, value);
	};

	const getDeduplicatedOptions = (
		baseOptions: string[],
		selectedOptions: string[],
	) => {
		//using set data structure so that duplicate values will be stored once
		const dedupedSet = new Set<string>();

		// Add each option that is not already selected.
		baseOptions.forEach((option) => {
			if (!selectedOptions.includes(option)) {
				dedupedSet.add(option);
			}
		});

		return Array.from(dedupedSet);
	};

	const selectedSuppressionOptions = values[values.data_type]?.suppress || [];
	const selectedPseudonymizationOptions =
		values[values.data_type]?.pseudonymize || [];
	const selectedGeneralizationOptions =
		values[values.data_type]?.generalize || [];

	const allSelectedOptions = [
		...selectedSuppressionOptions,
		...selectedPseudonymizationOptions,
		...selectedGeneralizationOptions,
	];

	const sensitivizationOptions =
		values.data_type === "medical"
			? getDeduplicatedOptions(
					medicalSuppressionDropdownOptions,
					allSelectedOptions,
			  )
			: getDeduplicatedOptions(
					spatioTemporalSuppressionDropdownOptions,
					allSelectedOptions,
			  );

	const isChunkingSelected = values.operations.includes("chunking");

	return (
		<>
			<div className="formComponent">
				<Typography variant="h5">K-Anonymized Release</Typography>
				<FormLabel>Select Quasi-identifiers :</FormLabel>
				<InfoIconContainer
					tooltipText={`
						Quasi-identifiers are pieces of information that are not of themselves unique identifiers, but are sufficiently well correlated with an entity that they can be combined with other quasi-identifiers to create a unique identifier.So we generalize them as part of K-anonymization.
					`}
				>
					<Select
						multiple
						required={true}
						name={`${values.data_type}.${
							isChunkingSelected
								? "quasi_identifiers"
								: "generalize"
						}`}
						formControlProps={{ margin: "normal" }}
						renderValue={(selected: any) => (
							<Box
								sx={{
									display: "flex",
									flexWrap: "wrap",
									gap: 0.5,
								}}
							>
								{selected.map((value) => (
									<Chip key={value} label={value} />
								))}
							</Box>
						)}
					>
						{values.data_type === "medical" && !isChunkingSelected
							? medicalGeneralizationOptions.map((el, index) => (
									<MenuItem value={el} key={index}>
										{el}
									</MenuItem>
							  ))
							: values.data_type === "spatioTemporal"
							? spatioTemporalGeneralizationOptions.map(
									(el, index) => (
										<MenuItem value={el} key={index}>
											{el}
										</MenuItem>
									),
							  )
							: values.data_type === "medical" &&
							  isChunkingSelected
							? chunkingMedicalQuasiIdentifiers.map(
									(el, index) => (
										<MenuItem value={el} key={index}>
											{el}
										</MenuItem>
									),
							  )
							: null}
					</Select>
				</InfoIconContainer>
				{!isChunkingSelected
					? values?.[`${values.data_type}`]?.generalize?.map(
							(option: string, index: number) =>
								option !== "PIN Code" && (
									<Box
										key={index}
										sx={{
											mt: 2,
											display: "flex",
											justifyContent: "space-around",
											width: "90%",
										}}
									>
										<Typography
											variant="h6"
											sx={{ flex: 0.5 }}
										>
											{option}
										</Typography>
										<FormLabel sx={{ flex: 1.3 }}>
											Level 1 width for {option}
										</FormLabel>
										<TextField
											required={true}
											name={`${values.data_type}.width.${option}`}
											type="number"
											sx={{ flex: 1, mr: 2 }}
										/>
										<FormLabel sx={{ flex: 1, ml: 2 }}>
											Number of Levels for {option}
										</FormLabel>
										<TextField
											required={true}
											name={`${values.data_type}.levels.${option}`}
											type="number"
											sx={{ flex: 1 }}
										/>
									</Box>
								),
					  )
					: values?.[`${values.data_type}`]?.quasi_identifiers?.map(
							(option: string, index: number) => {
								if (option !== "Blood Group") {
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
											<Typography
												variant="h6"
												sx={{ flex: 0.5 }}
											>
												{option}
											</Typography>
											<FormLabel sx={{ flex: 1.3 }}>
												Size for {option}
											</FormLabel>
											<TextField
												required={true}
												name={`${values.data_type}.numerical.${option}.size`}
												type="number"
												sx={{ flex: 1, mr: 2 }}
											/>
											<FormLabel sx={{ flex: 1, ml: 2 }}>
												Encode for {option}
											</FormLabel>
											<Box sx={{ flex: 1 }}>
												<Checkboxes
													name={`${values.data_type}.numerical.${option}.encode`}
													data={[
														{
															label: "",
															value: true,
														},
													]}
												/>
											</Box>
										</Box>
									);
								}
								return null;
							},
					  )}
				<br />
				<div className="kMuiInputContainer">
					<FormLabel>K</FormLabel>
					<InfoIconContainer
						tooltipText={`
						Privacy parameter for K-anonymization,higher k higher the privacy and lower the utility
					`}
					>
						{!isChunkingSelected ? (
							<div className="customNumberInput">
								<DecimalNumberInput
									componentName="{`${values?.data_type}.k_anonymize.k`}"
									min={1}
									step={0.1}
									value={
										values?.[`${values.data_type}`]
											?.k_anonymize?.k || 1
									}
									onChange={handleKChange}
									decimalPlaces={1}
								/>
							</div>
						) : (
							<div className="customNumberInput">
								<DecimalNumberInput
									componentName="{`${values?.data_type}.k`}"
									min={1}
									step={0.1}
									value={
										values?.[`${values.data_type}`]?.k || 1
									}
									onChange={handleKChange}
									decimalPlaces={1}
								/>
							</div>
						)}
						{/* <TextField
							required={true}
							name={`${values.data_type}.k_anonymize.k`}
							type="number"
						/> */}
					</InfoIconContainer>
				</div>
				{/* {isChunkingSelected && (
					<div className="kMuiInputContainer">
						<FormLabel>Sensitive Parameter</FormLabel>
						<InfoIconContainer
							tooltipText={`
							Select the sensitive parameter for the dataset.
						`}
						>
							<Select
								multiple
								required={true}
								name={`${values.data_type}.sensitive_parameter`}
								formControlProps={{ margin: "normal" }}
							>
								<MenuItem value="Health Condition">Health Condition</MenuItem>
							</Select>
						</InfoIconContainer>
					</div>
				)} */}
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
									componentName="{`${values?.data_type}.l_diversity.l`}"
									min={1}
									max={values?.[`${values.data_type}`]?.k_anonymize?.k}	
									step={1}
									value={
										values?.[`${values.data_type}`]
											?.l_diversity?.l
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
									componentName="{`${values?.data_type}.suppression_limit`}"
									min={0}
									max={1}
									step={0.01}
									value={
										values?.[`${values.data_type}`]
											?.suppression_limit
									}
									onChange={handleSuppressionLimitChange}
									decimalPlaces={10}
								/>
							</div>
						</InfoIconContainer>
					</div>
				)}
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
			</div>

			<Summary />
		</>
	);
};

export default Generalization;
