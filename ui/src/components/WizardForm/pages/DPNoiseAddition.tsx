import { CardHeader, MenuItem } from "@mui/material";
import { Select, TextField } from "mui-rff";

const DPNoiseAddition = () => {
	return (
		<>
			<CardHeader title={"Differentially Private Release"} />

			<div className="formComponent">
				<Select
					required={true}
					label="DP Query"
					name="dp_query"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value="Test Result" key={1}>
						Test Result
					</MenuItem>
				</Select>
				<Select
					required={true}
					label="DP Aggregation"
					name="dp_aggregation"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"PIN Code"} key={1}>
						PIN Code
					</MenuItem>
				</Select>

				<TextField
					required={true}
					label="Epsilon"
					className="finalFormInput"
					name="dp_epsilon_step"
					type="number"
				/>
			</div>
		</>
	);
};

export default DPNoiseAddition;
