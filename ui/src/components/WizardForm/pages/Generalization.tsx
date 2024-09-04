/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { CheckboxData, Checkboxes, Select } from "mui-rff";
import { TextField } from "mui-rff";
import { MenuItem, Typography, Box, Chip } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";
import Summary from "./Summary";

const Generalization = () => {
	const values = useContext(FormValuesContext);

	const checkboxData: CheckboxData = {};

	return (
		<>
			<div className="formComponent">
				<Typography variant="h5">K-Anonymized Release</Typography>

				<Select
					multiple
					required={true}
					label="Select Quasi-identifiers :"
					name={`${values.data_type}.generalize`}
					formControlProps={{ margin: "normal" }}
					renderValue={(selected) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					<MenuItem value={"Age"} key={1}>
						Age
					</MenuItem>
				</Select>

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="K"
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
