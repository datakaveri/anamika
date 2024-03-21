import { Grid } from "@mui/material";
import { Field } from "react-final-form";
import { TextField } from 'mui-rff';


const Aggregation = () => {
	return (
		<>
			<label>Aggregation</label>
			<Grid item xs={9}>
				<label>aggregationPerUser</label>
			</Grid>
			<Grid item xs={5}>
				<TextField
					label="trueValue"
					className="finalFormInput"
					name="aggregationPerUser.trueValue"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<TextField
					label="groupbyCol"
					className="finalFormInput"
					name="aggregationPerUser.groupbyCol"
					type="number"
				/>
			</Grid>
			<Grid item xs={10}>
				<label>aggregationAcrossUsers</label>
			</Grid>
			<Grid item xs={5}>
				<TextField
					label="minEventOccurences"
					className="finalFormInput"
					name="aggregationAcrossUsers.minEventOccurences"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<TextField
					label="trueValueThreshold"
					className="finalFormInput"
					name="aggregationAcrossUsers.trueValueThreshold"
					type="number"
				/>
			</Grid>
		</>
	);
};

export default Aggregation;
