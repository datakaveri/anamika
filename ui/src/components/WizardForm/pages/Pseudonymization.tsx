/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { Select } from "mui-rff";
import { Chip, MenuItem, Typography } from "@mui/material";
import { FormValuesContext } from "..";
import { useContext } from "react";
import Box from "@mui/material/Box";

const Pseudonymization = () => {
  const values = useContext(FormValuesContext);
  let pseudonymizationOptions: string[] = [];

  pseudonymizationOptions = ["Name", "Patient ID"];

  return (
    <>
      <Typography variant="h5">Psuedonymization</Typography>

      <div className="formComponent">
        <Select
          multiple
          name={`${values.data_type}.pseudonymize`}
          label="Which combination of two attributes should be replaced with a unique, irreversible identifier?"
          formControlProps={{ margin: "normal" }}
          renderValue={(selected) => (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
              {selected.map((value) => (
                <Chip key={value} label={value} />
              ))}
            </Box>
          )}
        >
          {pseudonymizationOptions.map((el, index) => (
            <MenuItem value={el} key={index}>
              {el}
            </MenuItem>
          ))}
        </Select>
      </div>
    </>
  );
};

export default Pseudonymization;
