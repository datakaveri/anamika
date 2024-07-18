import Typography from "@mui/material/Typography/Typography";
import { Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { Box, Chip, MenuItem } from "@mui/material";

const SpatioTemporalGeneralization = () => {
	const values = useContext(FormValuesContext);

	return (
		<div className="formComponent">
			{/* "spatial_generalize": {
					"spatial_attribute": "location.coordinates",
					"h3_resolution": 7,
					"filter_attribute": "license_plate",
					"filter_event_occurences": 30,
					"filter_attribute_by": ["HAT", "Date"]
				},
				"temporal_generalize": {
					"temporal_attribute": "observationDateTime",
					"start_time": 9,
					"end_time": 20
				}, */}
			<Typography variant="h6">spatioGeneralize</Typography>
			<Select
				required={true}
				label="spatial_attribute"
				name={`${values.data_type}.differential_privacy.spatio_generalize.spatial_attribute`}
				formControlProps={{ margin: "normal" }}
			>
				<MenuItem value={"location.coordinates"} key={1}>
					location.coordinates
				</MenuItem>
			</Select>

			<Select
				required={true}
				label="filter_attribute"
				name={`${values.data_type}.differential_privacy.spatio_generalize.filter_attribute`}
				formControlProps={{ margin: "normal" }}
			>
				<MenuItem value={"filter_attribute"} key={1}>
					license_plate
				</MenuItem>
			</Select>

			<Select
				multiple
				name={`${values.data_type}.differential_privacy.spatio_generalize.filter_attribute_by`}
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
				<MenuItem value={el.value} key={index}>
					{el.label}
				</MenuItem>
			</Select>

			<Typography variant="h6">temporalGeneralize</Typography>
		</div>
	);
};

export default SpatioTemporalGeneralization;
