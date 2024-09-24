/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { Checkboxes, Select } from "mui-rff";
import { TextField } from "mui-rff";
import { MenuItem, Typography, Box, Chip, FormLabel } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";
import Summary from "./Summary";

const Generalization = () => {
	const values = useContext(FormValuesContext);

	const checkboxData: any = {};

	let generalizationOptions: string[] = [
		"Height",
		"Weight",
		"Age",
		"PIN Code",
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
				<Select
					multiple
					required={true}
					name={`${values.data_type}.generalize`}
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
					{generalizationOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>

				{values?.[`${values.data_type}`]?.generalize?.map(
					(option: string, index: number) =>
						option !== "PIN Code" && (
							<Box key={index} sx={{ mt: 2 }}>
								<Typography variant="h6">{option}</Typography>
								<FormLabel>
									Level 1 width for {option}
								</FormLabel>
								<TextField
									required={true}
									name={`${values.data_type}.width.${option}`}
									type="number"
								/>
								<FormLabel>
									Number of Levels for {option}
								</FormLabel>
								<TextField
									required={true}
									name={`${values.data_type}.levels.${option}`}
									type="number"
								/>
							</Box>
						),
				)}
				<div className="kMuiInputContainer">
					<FormLabel>K</FormLabel>
					<TextField
						required={true}
						name={`${values.data_type}.k_anonymize.k`}
						type="number"
					/>
				</div>

				<div className="kMuiInputContainer">
					<Checkboxes
						label="	Allow Record Suppression"
						name={`${values.data_type}.allow_record_suppression`}
						required={true}
						data={checkboxData}
					/>
				</div>
			</div>
			<Summary />
		</>
	);
};

export default Generalization;
