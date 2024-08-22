import { CardHeader } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormValuesContext } from "..";
import { useContext } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";

const Summary = () => {
	const values = useContext(FormValuesContext);

	const initialValues = {
		spatioTemporal: {
			spatial_generalize: {
				spatial_attribute: "location.coordinates",
				filter_attribute: "license_plate",
			},
			temporal_generalize: {
				temporal_attribute: "observationDateTime",
			},
			differential_privacy: {
				dp_aggregate_attribute: ["HAT", "Date", "license_plate"],
				global_max_value: 65,
				global_min_value: 0,
				dp_epsilon_step: 0.1,
			},
		},
	};

	const finalOutput = convertStringsToNumbers(values);
	const mergedValues = deepMerge(finalOutput, initialValues);

	return (
		<>
			<CardHeader title="Summary" />
			<InputValues values={mergedValues} />
		</>
	);
};

export default Summary;
