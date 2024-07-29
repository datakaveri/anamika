import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
import {
	getRunInference,
	getRunInferenceError,
	getRunInferenceStatus,
	runGetInference,
} from "@/store/getInference/getInferenceSlice";
import { Card, CardHeader, Container } from "@mui/material";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { transformData } from "./reformat";
import Panel from "./Panel";

const InferenceVisualizer = () => {
	const dispatch = useDispatch();

	const getInferenceResponse = useSelector(getRunInference);
	const getInferenceStatus = useSelector(getRunInferenceStatus);
	const getInferenceError = useSelector(getRunInferenceError);

	useEffect(() => {
		dispatch(runGetInference());
	}, [dispatch]);

	return (
		<Container maxWidth="xl">
			<Card>
				<CardHeader title={"Inference Visualizer"} />
				{getInferenceStatus === "pending" && <FullScreenLoader />}
				{getInferenceStatus === "succeeded" && <Panel />}
			</Card>
		</Container>
	);
};

export default InferenceVisualizer;
