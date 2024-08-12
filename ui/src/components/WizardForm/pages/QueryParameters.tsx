import Typography from "@mui/material/Typography";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { Box, Chip, MenuItem, CardHeader } from "@mui/material";
import "./styles.scss";

const QueryParameters = () => {
    const values = useContext(FormValuesContext);

    return (
        <>
            <CardHeader title={"DP Query Parameters"} />

            <Box className="formComponent" sx={{ '& > *': { marginBottom: '16px' } }}>
                <Select
                    required={true}
                    label="Choose Sensitive Attribute"
                    name={`${values.data_type}.differential_privacy.dp_output_attribute`}
                    formControlProps={{ margin: "normal" }}
                >
                    <MenuItem value={"speed"} key={1}>
                        Speed
                    </MenuItem>
                </Select>

                <Select
                    required={true}
                    label="Choose Type of Statistical Output"
                    name={`${values.data_type}.differential_privacy.dp_query`}
                    formControlProps={{ margin: "normal" }}
                >
                    <MenuItem value="count" key={1}>
                        Count Above Threshold
                    </MenuItem>
                    <MenuItem value="mean" key={2}>
                        Mean
                    </MenuItem>
                </Select>

                {values?.[`${values.data_type}`]?.differential_privacy?.dp_query === "count" && (
                    <TextField
                        required={true}
                        label="Set count threshold"
                        name={`${values.data_type}.differential_privacy.count_value`}
                        type="number"
                    />
                )}

                <Select
                    // multiple
                    required={true}
                    name={`${values.data_type}.spatial_generalize.filter_attribute_by`}
                    label="Choose Type of Aggregation:"
                    formControlProps={{ margin: "normal" }}
                    // renderValue={(selected) => (
                        // <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                        //     {selected.map((value) => (
                        //         <Chip key={value} label={value} />
                        //     ))}
                        // </Box>
                    // )}
                >
                    <MenuItem value={"HAT"} key={1}>
                        H3 and Timeslot (HAT)
                    </MenuItem>
                </Select>

                {values?.[`${values.data_type}`]?.spatial_generalize?.filter_attribute_by === "HAT" && (

                   <TextField
                       required={true}
                       label="Choose Spatial resolution"
                       name={`${values.data_type}.spatial_generalize.h3_resolution`}
                       type="number"
                   />

                )}

                    {values?.[`${values.data_type}`]?.spatial_generalize?.filter_attribute_by === "HAT" && (

                    <TextField
                        required={true}
                        label="Choose Timeslot resolution"
                        name={`${values.data_type}.spatial_generalize.timeslot_resolution`}
                        type="number"
                    />

                    )}

                
            </Box>
        </>
    );
};

export default QueryParameters;
