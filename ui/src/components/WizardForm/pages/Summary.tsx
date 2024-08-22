import { CardHeader } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormValuesContext } from "..";
import { useContext } from "react";

const Summary = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title="Summary" />
			<InputValues values={values} />
		</>
	);
};

export default Summary;
