import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";
import { Select } from "mui-rff";
import { TextField } from 'mui-rff';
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
				<TextField
					label="h3Resolution"
					name="spatioGeneralization.h3Resolution"
					type="number"
				/>
			</div>
			<label>temporal-generalization</label>
			<div>
				<Select
					label="datetimeCol"
					name="spatioGeneralization.datetimeCol"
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
				<TextField
					label="startTime"
					name="temporalGeneralization.startTime"
					type="number"
				/>
			</div>
			<div>
				<TextField
					label="endTime"
					name="temporalGeneralization.endTime"
					type="number"
				/>
			</div>
		</>
	);
};

export default Generalization;
