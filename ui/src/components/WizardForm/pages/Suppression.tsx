import { Fragment } from "react";
import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";

export const Suppression = () => {
	return (
		<>
			<div>
				<label>Suppression</label>
			</div>
			{dropdownOptions.map((el, index) => (
				<Fragment key={index}>
					<label>
						<Field
							name="suppression"
							component="input"
							type="checkbox"
							value={el}
						/>{" "}
						{el}
					</label>
					<br />
				</Fragment>
			))}
		</>
	);
};
