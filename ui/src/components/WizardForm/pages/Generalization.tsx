import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";

const Generalization = () => {
	return (
		<>
			<div>
				<label>Generalization</label>
			</div>
			<label>spatio-generalization</label>
			<div>
				<label>locationCol</label>
				<Field
					name="spatioGeneralization.locationCol"
					component="select"
				>
					<option />
					{dropdownOptions.map((el, index) => (
						<option value={el} key={index}>
							{el}
						</option>
					))}
				</Field>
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
				<label>dateTimeCol</label>
				<Field
					name="temporalGeneralization.dateTimeCol"
					component="select"
				>
					<option />
					{dropdownOptions.map((el, index) => (
						<option value={el} key={index}>
							{el}
						</option>
					))}
				</Field>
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
