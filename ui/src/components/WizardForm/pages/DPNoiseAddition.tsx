import { CardHeader, MenuItem } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { dropdownOptions } from "../../../constants/dropdownOptions";

const DPNoiseAddition = () => {
	return (
		<>
			<CardHeader title={"DP - Noise Addition"} />

			<div className="formComponent">
				<Select
					label="DP Aggregation"
					name="dp_aggregation"
					formControlProps={{ margin: "normal" }}
				>
					{dropdownOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>
				<Select
					label="DP Query"
					name="dp_query"
					formControlProps={{ margin: "normal" }}
				>
					{dropdownOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>
				<TextField
					label="Epsilon"
					className="finalFormInput"
					name="dp_epsilon"
					type="number"
				/>
			</div>
		</>
	);
};

export default DPNoiseAddition;
