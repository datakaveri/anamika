import { Box, Chip, MenuItem, Select } from "@mui/material";

const FilterAttributeBy = () => {
	return (
		<Select
			multiple
			required={true}
			label="Choose Type of Aggregation:"
			// formControlProps={{ margin: "normal" }}
		>
			<MenuItem value={"HAT"} key={1}>
				H3 and Timeslot (HAT)
			</MenuItem>
		</Select>
	);
};

export default FilterAttributeBy;
