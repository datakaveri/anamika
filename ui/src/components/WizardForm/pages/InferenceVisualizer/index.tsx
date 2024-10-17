import { Card, CardHeader } from "@mui/material";
import Panel from "./Panel";
import CustomButton from "@/components/CustomButton/CustomButton";
import { useDispatch, useSelector } from "react-redux";
import { useContext } from "react";
import { FormValuesContext } from "../..";
import { incrementByAmount } from "@/store/counter/counterSlice";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import {
	getPipelineError,
	getPipelineResponse,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";
import ErrorComponent from "./components/ErrorComponent";
import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";

const InferenceVisualizer = () => {
	const dispatch = useDispatch();
	const values = useContext(FormValuesContext);

	const pipelineResponse = useSelector(getPipelineResponse);
	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineError = useSelector(getPipelineError);

	return (
		<Card>
			<CardHeader title={"Inference Visualizer"} />
			{pipelineStatus === "pending" && <FullScreenLoader />}
			{pipelineStatus === "succeeded" && (
				<>
					{(pipelineResponse.status === "Success" || pipelineResponse.status === "success") && (
						<Panel />
					)}
					{pipelineResponse.status === "failed" && (
						<ErrorComponent
							message={pipelineResponse.error_message as string}
						/>
					)}
				</>
			)}
			{/* <Panel /> */}
			{/*
			{pipelineStatus === "failed" && (
				<ErrorComponent message={pipelineError as string} />
			)} */}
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
