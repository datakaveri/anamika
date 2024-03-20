// import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";
import { CheckboxData, Checkboxes } from "mui-rff";

export const Suppression = () => {
	const checkboxData: CheckboxData[] = [];
	dropdownOptions.map((el) => {
		checkboxData.push({
			label: el,
			value: el,
		});
		return null;
	});

	return (
		<>
			<div>
				<label>Suppression</label>
			</div>

			<Checkboxes
				name="suppression"
				required={true}
				data={checkboxData}
			/>
		</>
	);
};
