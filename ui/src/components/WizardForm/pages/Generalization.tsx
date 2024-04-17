import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { CardHeader, MenuItem } from "@mui/material";
import "./styles.scss";

const Generalization = () => {
	return (
		<>
			<CardHeader title={"K-Anonymised Release"} />

			<div className="formComponent">
				<Select
					required={true}
					label="Generalize"
					name="generalize"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"Age"} key={1}>
						Age
					</MenuItem>
				</Select>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="K value"
						name="k"
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Min bin value"
						name="min_bin_value"
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Max bin value"
						name="max_bin_value"
						type="number"
					/>
				</div>
			</div>
		</>
	);
};

export default Generalization;
