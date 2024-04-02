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
					{/* {dropdownOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))} */}
					<MenuItem value="Diagnosis" key={1}>
						Diagnosis
					</MenuItem>
				</Select>
				<Select
					required={true}
					label="DP Aggregation"
					name="dp_aggregation"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"Hashed Value"} key={1}>
						Hashed Value
					</MenuItem>
				</Select>

				<TextField
					required={true}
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
