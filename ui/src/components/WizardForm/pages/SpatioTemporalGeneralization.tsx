/*import Typography from "@mui/material/Typography/Typography";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { Box, Chip, MenuItem } from "@mui/material";

const SpatioTemporalGeneralization = () => {
	const values = useContext(FormValuesContext);

	return (
		<div className="formComponent">
			<Typography variant="h6">spatioGeneralize</Typography>
			<Select
				required={true}
				label="spatial_attribute"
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
					label="h3_resolution"
					className="finalFormInput"
					name={`${values.data_type}.spatio_generalize.h3_resolution`}
					type="number"
				/>
			</div>

			<Select
				required={true}
				label="filter_attribute"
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
					label="filter_event_occurences"
					className="finalFormInput"
					name={`${values.data_type}.spatio_generalize.filter_event_occurences`}
					type="number"
				/>
			</div>

			<Select
				multiple
				name={`${values.data_type}.spatio_generalize.filter_attribute_by`}
				label="filter_attribute_by"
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

			<Typography variant="h6">temporalGeneralize</Typography>

			<Select
				required={true}
				label="temporal_attribute"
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
					label="start_time"
					className="finalFormInput"
					name={`${values.data_type}.temporal_generalize.start_time`}
					type="number"
				/>
			</div>

			<div className="kMuiInputContainer">
				<TextField
					required={true}
					label="end_time"
					className="finalFormInput"
					name={`${values.data_type}.temporal_generalize.end_time`}
					type="number"
				/>
			</div>
		</div>
	);
};

export default SpatioTemporalGeneralization;*/
