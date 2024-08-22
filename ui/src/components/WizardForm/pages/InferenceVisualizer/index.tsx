import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
import { Card, CardHeader, Container } from "@mui/material";
import { useSelector } from "react-redux";
import Panel from "./Panel";
import ErrorComponent from "./ErrorComponent";
import {
	getPipelineError,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";

const InferenceVisualizer = () => {
	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineError = useSelector(getPipelineError);

	return (
		<Container maxWidth="xl">
			<Card>
				<CardHeader title={"Inference Visualizer"} />
				{/* {pipelineStatus === "pending" && <FullScreenLoader />}
				{pipelineStatus === "succeeded" && <Panel />}
				{pipelineStatus === "failed" && (
					<ErrorComponent message={pipelineError as string} />
				)} */}
				<Panel />
			</Card>
		</Container>
	);
};

export default InferenceVisualizer;
