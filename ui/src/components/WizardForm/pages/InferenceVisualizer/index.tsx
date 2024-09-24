import { Card, CardHeader } from "@mui/material";
import Panel from "./Panel";
import CustomButton from "@/components/CustomButton/CustomButton";
import { useDispatch } from "react-redux";
import { useContext } from "react";
import { FormValuesContext } from "../..";
import { incrementByAmount } from "@/store/counter/counterSlice";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";

const InferenceVisualizer = () => {
	const dispatch = useDispatch();
	const values = useContext(FormValuesContext);

	return (
		<Card>
			<CardHeader title={"Inference Visualizer"} />
			<Panel />
			<div className="buttons">
				<CustomButton
					onClick={() => {
						if (values.operations.includes("dp")) {
							dispatch(incrementByAmount(5));
						} else if (values.operations.includes("k_anonymize")) {
							dispatch(incrementByAmount(6));
						}
					}}
					startIcon={<ArrowBackIcon />}
				>
					Previous
				</CustomButton>
			</div>
		</Card>
	);
};

export default InferenceVisualizer;
