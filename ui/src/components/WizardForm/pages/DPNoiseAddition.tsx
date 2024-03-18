import { Grid } from "@mui/material";
import { Field } from "react-final-form";

const DPNoiseAddition = () => {
	return (
		<>
			<label>DP - Noise Addition</label>
			<Grid item xs={9}>
				<label>differentialPrivacy</label>
			</Grid>
			<Grid item xs={5}>
				<label>globalMaxValue</label>
				<Field
					className="finalFormInput"
					name="differentialPrivacy.globalMaxValue"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<label>globalMinValue</label>
				<Field
					className="finalFormInput"
					name="differentialPrivacy.globalMinValue"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={10}>
				<label>epsilon</label>
			</Grid>
			<Grid item xs={5}>
				<label>query1</label>
				<Field
					className="finalFormInput"
					name="differentialPrivacy.epsilon.query1"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<label>query2</label>
				<Field
					className="finalFormInput"
					name="differentialPrivacy.epsilon.query2"
					component="input"
					type="number"
				/>
			</Grid>
			<Grid item xs={4} />
		</>
	);
};

export default DPNoiseAddition;
