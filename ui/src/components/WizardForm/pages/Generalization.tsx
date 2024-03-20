import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";
import { Select } from "mui-rff";
import { MenuItem } from "@mui/material";

const Generalization = () => {
	return (
		<>
			<div>
				<label>Generalization</label>
			</div>
			<label>spatio-generalization</label>
			<div>
				<Select
					label="locationCol"
					name="spatioGeneralization.locationCol"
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
				<label>h3Resolution</label>
				<Field
					name="spatioGeneralization.h3Resolution"
					component="input"
					type="number"
				/>
			</div>
			<label>temporal-generalization</label>
			<div>
				<Select
					label="dateTimeCol"
					name="temporalGeneralization.dateTimeCol"
					formControlProps={{ margin: "normal" }}
				>
					<option />
					{dropdownOptions.map((el, index) => (
						<option value={el} key={index}>
							{el}
						</option>
					))}
				</Select>
			</div>

			<div>
				<label>startTime</label>
				<Field
					className="finalFormInput"
					name="temporalGeneralization.startTime"
					component="input"
					type="number"
				/>
			</div>
			<div>
				<label>endTime</label>
				<Field
					className="finalFormInput"
					name="temporalGeneralization.endTime"
					component="input"
					type="number"
				/>
			</div>
		</>
	);
};

export default Generalization;
