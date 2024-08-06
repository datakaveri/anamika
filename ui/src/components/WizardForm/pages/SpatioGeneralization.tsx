import Typography from "@mui/material/Typography";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { Box, Chip, MenuItem, CardHeader } from "@mui/material";
import "./styles.scss";

const SpatioGeneralization = () => {
    const values = useContext(FormValuesContext);

    return (
        <>
            <CardHeader title={"Spatio Generalization"} />

            <div className="formComponent">
                <Select
                    required={true}
                    label="Which attribute represents the spatial location?"
                    name={`${values.data_type}.spatio_generalize.spatial_attribute`}
                    formControlProps={{ margin: "normal" }}
                >
                    <MenuItem value={"location.coordinates"} key={1}>
                        location.coordinates
                    </MenuItem>
                </Select>

                <div className="kMuiInputContainer">
                    <TextField
                        required={true}
                        label="How detailed should the spatial generalization be (higher resolution means smaller hexagons)?"
                        name={`${values.data_type}.spatio_generalize.h3_resolution`}
                        type="number"
                    />
                </div>

                <Select
                    required={true}
                    label="Which attribute should be used to filter data?"
                    name={`${values.data_type}.spatio_generalize.filter_attribute`}
                    formControlProps={{ margin: "normal" }}
                >
                    <MenuItem value={"filter_attribute"} key={1}>
                        license_plate
                    </MenuItem>
                </Select>

                <div className="kMuiInputContainer">
                    <TextField
                        required={true}
                        label="How many occurrences of the filter attribute in the spatial generalization area should there be in order to keep that specific occurrence of the attribute?"
                        name={`${values.data_type}.spatio_generalize.filter_event_occurences`}
                        type="number"
                    />
                </div>

                <Select
                    multiple
                    name={`${values.data_type}.spatio_generalize.filter_attribute_by`}
                    label="Across what attributes do you want to filter the attribute?"
                    formControlProps={{ margin: "normal" }}
                    renderValue={(selected) => (
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                            {selected.map((value) => (
                                <Chip key={value} label={value} />
                            ))}
                        </Box>
                    )}
                >
                    <MenuItem value={"HAT"} key={1}>
                        HAT
                    </MenuItem>
                    <MenuItem value={"Date"} key={2}>
                        Date
                    </MenuItem>
                </Select>
            </div>
        </>
    );
};

export default SpatioGeneralization;