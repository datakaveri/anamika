// import { Field } from "react-final-form";
import { CardHeader } from "@mui/material";
import { suppressionDropdownOptions } from "../../../constants/dropdownOptions";
import { CheckboxData, Checkboxes } from "mui-rff";

export const Suppression = () => {
	const checkboxData: CheckboxData[] = [];
	suppressionDropdownOptions.map((el) => {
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
				<Checkboxes name="suppress" data={checkboxData} />
			</div>
		</>
	);
};
