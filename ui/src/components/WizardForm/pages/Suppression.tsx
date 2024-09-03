/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { Box, Chip, MenuItem, Typography } from "@mui/material";
import { suppressionDropdownOptions } from "../../../constants/dropdownOptions";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";

export const Suppression = () => {
  const values = useContext(FormValuesContext);
  const checkboxData: CheckboxData[] = [];

  suppressionDropdownOptions.map((el) => {
    checkboxData.push({
      label: el,
      value: el,
    });
    return null;
  });

  return (
    <>
      <Typography variant="h5"> Attribute Suppression </Typography>

      <div className="formComponent">
        <Select
          multiple
          name={`${values.data_type}.suppress`}
          label="What attributes should be completely removed from the data?"
          formControlProps={{ margin: "normal" }}
          renderValue={(selected) => (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
              {selected.map((value) => (
                <Chip key={value} label={value} />
              ))}
            </Box>
          )}
        >
          {checkboxData.map((el, index) => (
            <MenuItem value={el.value} key={index}>
              {el.label}
            </MenuItem>
          ))}
        </Select>
      </div>
    </>
  );
};
