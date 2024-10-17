/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { Checkboxes, Select } from "mui-rff";
import { TextField } from "mui-rff";
import { MenuItem, Typography, Box, Chip, FormLabel } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";
import Summary from "./Summary";
import InfoIconContainer from "@/components/InfoIcon/InfoIconContainer";

const Generalization = () => {
	const values = useContext(FormValuesContext);

	const checkboxData: any = {};

	let medicalGeneralizationOptions = ["Height", "Weight", "Age", "PIN Code"];

	let spatioTemporalGeneralizationOptions = [
		"last_stop_id",
		"trip_delay",
		"trip_id",
		"speed",
	];

	// generalizationOptions =
	// 	values.medical && values.medical.suppress && values.medical.pseudonymize
	// 		? suppressionDropdownOptions.filter(
	// 				(option) =>
	// 					!values.medical.suppress.includes(option) &&
	// 					!values.medical.pseudonymize.includes(option)
	// 				// eslint-disable-next-line no-mixed-spaces-and-tabs
	// 		  )
	// 		: [];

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
						name={`${values.data_type}.generalize`}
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
						{values.data_type === "medical"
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
							: null}
					</Select>
				</InfoIconContainer>

				{values?.[`${values.data_type}`]?.generalize?.map(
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
								<Typography variant="h6" sx={{ flex: 0.5 }}>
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
				)}
				<br />
				<div className="kMuiInputContainer">
					<FormLabel>K</FormLabel>
					<InfoIconContainer
						tooltipText={`
						Privacy parameter for K-anonymization,higher k higher the privacy and lower the utility
					`}
					>
						<TextField
							required={true}
							name={`${values.data_type}.k_anonymize.k`}
							type="number"
						/>
					</InfoIconContainer>
				</div>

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
