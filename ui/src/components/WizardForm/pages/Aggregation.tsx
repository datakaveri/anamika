import { Grid } from "@mui/material";
import { Field } from "react-final-form";

const Aggregation = () => {
	return (
		<>
			<label>Aggregation</label>
			<Grid item xs={9}>
				<label>aggregationPerUser</label>
			</Grid>
			<Grid item xs={5}>
				<label>trueValue</label>
				<Field
					className="finalFormInput"
					name="aggregationPerUser.trueValue"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<label>groupByCol</label>
				<Field
					className="finalFormInput"
					name="aggregationPerUser.groupByCol"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={10}>
				<label>aggregationAcrossUsers</label>
			</Grid>
			<Grid item xs={5}>
				<label>minEventOccurences</label>
				<Field
					className="finalFormInput"
					name="aggregationAcrossUsers.minEventOccurences"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<label>trueValueThreshold</label>
				<Field
					className="finalFormInput"
					name="aggregationAcrossUsers.trueValueThreshold"
					component="input"
					type="number"
				/>
			</Grid>
		</>
	);
};

export default Aggregation;
