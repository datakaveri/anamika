import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";

const Pseudonymization = () => {
	return (
		<>
			<div>
				<label>Pseudonymization</label>
			</div>

			<Field name="pseudonymization" component="select">
				<option />
				{dropdownOptions
					// .filter((el) => !getFinalOutput().suppression.includes(el))
					.map((el, index) => (
						<option value={el} key={index}>
							{el}
						</option>
					))}
			</Field>
		</>
	);
};

export default Pseudonymization;
