import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
import {
	getRunInferenceError,
	getRunInferenceStatus,
	runGetInference,
} from "@/store/getInference/getInferenceSlice";
import { Card, CardHeader, Container } from "@mui/material";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import Panel from "./Panel";
import ErrorComponent from "./ErrorComponent";

const InferenceVisualizer = () => {
	const dispatch = useDispatch();

	const getInferenceStatus = useSelector(getRunInferenceStatus);
	const getInferenceError = useSelector(getRunInferenceError);

	useEffect(() => {
		dispatch(runGetInference());
	}, [dispatch]);

	return (
		<Container maxWidth="xl">
			<Card>
				<CardHeader title={"Inference Visualizer"} />
				{/* {getInferenceStatus === "pending" && <FullScreenLoader />}
				{getInferenceStatus === "succeeded" && <Panel />}
				{getInferenceStatus === "failed" && (
					<ErrorComponent message={getInferenceError as string} />
				)} */}
				<Panel />
			</Card>
		</Container>
	);
};

export default InferenceVisualizer;
