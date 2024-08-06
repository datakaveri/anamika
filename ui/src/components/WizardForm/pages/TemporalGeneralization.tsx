import Typography from "@mui/material/Typography";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { MenuItem, CardHeader } from "@mui/material";
import "./styles.scss";

const TemporalGeneralization = () => {
    const values = useContext(FormValuesContext);

    return (
        <>
            <CardHeader title={"Temporal Generalization"} />

            <div className="formComponent">
                <Select
                    required={true}
                    label="Which field represents the timestamp?"
                    name={`${values.data_type}.temporal_generalize.temporal_attribute`}
                    formControlProps={{ margin: "normal" }}
                >
                    <MenuItem value={"observationDateTime"} key={1}>
                        observationDateTime
                    </MenuItem>
                </Select>

                <div className="kMuiInputContainer">
                    <TextField
                        required={true}
                        label="What is the first value of hour that you want to keep records for?"
                        name={`${values.data_type}.temporal_generalize.start_time`}
                        type="number"
                    />
                </div>

                <div className="kMuiInputContainer">
                    <TextField
                        required={true}
                        label="What is the last value of hour that you want to keep records for?"
                        name={`${values.data_type}.temporal_generalize.end_time`}
                        type="number"
                    />
                </div>
            </div>
        </>
    );
};

export default TemporalGeneralization;