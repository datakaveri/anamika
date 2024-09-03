/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { Checkbox, MenuItem, Typography, Box } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";
import Summary from "./Summary";

const Generalization = () => {
  const values = useContext(FormValuesContext);

  return (
    <>
      <Typography variant="h5">K-Anonymized Release</Typography>

      <div className="formComponent">
        <Select
          required={true}
          label="Select Quasi-identifiers :"
          name={`${values.data_type}.generalize`}
          formControlProps={{ margin: "normal" }}
        >
          <MenuItem value={"Age"} key={1}>
            Age
          </MenuItem>
        </Select>
        <div className="kMuiInputContainer">
          <TextField
            required={true}
            label="K :"
            name={`${values.data_type}.k_anonymize.k`}
            type="number"
          />
        </div>
        {/*
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="What is the smallest value allowed in a generalized bin?"
						name={`${values.data_type}.k_anonymize.min_bin_value`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="What is the largest value allowed in a generalized bin?"
						name={`${values.data_type}.k_anonymize.max_bin_value`}
						type="number"
					/>
				</div>
				*/}
      </div>

      <div>
        <Box display="flex" alignItems={"center"}>
          <Typography variant="h5">Allow Record Suppression :</Typography>
          <Checkbox />
        </Box>
      </div>

      <Summary />
    </>
  );
};

export default Generalization;
