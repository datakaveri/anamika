import { dropdownOptions } from "../../../constants/dropdownOptions";
import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { CardHeader, MenuItem } from "@mui/material";

const Generalization = () => {
	return (
		<>
			<CardHeader title={"K-Anonymity"} />

			<div className="formComponent">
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
				<TextField label="K value" name="k" type="number" />
				<TextField
					label="Min bin value"
					name="min_bin_value"
					type="number"
				/>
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
