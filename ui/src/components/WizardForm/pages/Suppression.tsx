// import { Field } from "react-final-form";
import { CardHeader } from "@mui/material";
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
			<CardHeader title={"Suppression"} />
			<div className="formComponent">
				<Checkboxes
					name="suppress"
					required={true}
					data={checkboxData}
				/>
			</div>
		</>
	);
};
