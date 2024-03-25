import { dropdownOptions } from "../../../constants/dropdownOptions";
import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { MenuItem } from "@mui/material";

const Generalization = () => {
	return (
		<>
			<div
				style={{
					width: "100%",
				}}
			>
				<label>K-Anonymity</label>
			</div>
			<div>
				<Select
					label="Generalize"
					name="generalize"
					formControlProps={{ margin: "normal" }}
				>
					{dropdownOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>
			</div>
			<div>
				<TextField label="K value" name="k" type="number" />
			</div>
			<div>
				<TextField
					label="Min bin value"
					name="min_bin_value"
					type="number"
				/>
			</div>
			<div>
				<TextField
					label="Max bin value"
					name="max_bin_value"
					type="number"
				/>
			</div>
		</>
	);
};

export default Generalization;
