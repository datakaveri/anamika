import { Grid } from "@mui/material";
import { Field } from "react-final-form";
import { TextField } from "mui-rff";

const DPNoiseAddition = () => {
	return (
		<>
			<label>DP - Noise Addition</label>
			<Grid item xs={9}>
				<label>differentialPrivacy</label>
			</Grid>
			<Grid item xs={5}>
				<TextField
					label="globalMaxValue"
					className="finalFormInput"
					name="differentialPrivacy.globalMaxValue"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<TextField
					label="globalMinValue"
					className="finalFormInput"
					name="differentialPrivacy.globalMinValue"
					type="number"
				/>
			</Grid>
			<Grid item xs={10}>
				<label>epsilon</label>
			</Grid>
			<Grid item xs={5}>
				<TextField
					label="Epsilon for Query 1"
					className="finalFormInput"
					name="differentialPrivacy.epsilon.query1"
					type="number"
				/>
			</Grid>
			<Grid item xs={1} />
			<Grid item xs={5}>
				<TextField
					label="Epsilon for Query 2"
					className="finalFormInput"
					name="differentialPrivacy.epsilon.query2"
					type="number"
				/>
			</Grid>
			<Grid item xs={4} />
		</>
	);
};

export default DPNoiseAddition;
