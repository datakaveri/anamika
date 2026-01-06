import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import {
	getRunInferenceError,
	getRunInferenceStatus,
	runGetInference,
} from "@/store/getInference/getInferenceSlice";
import { Card, CardHeader, Container } from "@mui/material";
import { createContext, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import ErrorComponent from "./ErrorComponent";
import Panel from "./Panel";

export const FormValuesContext = createContext(null);

const InferenceVisualizer = () => {
	const dispatch = useDispatch();
	const [values, setValues] = useState();

	const getInferenceStatus = useSelector(getRunInferenceStatus);
	const getInferenceError = useSelector(getRunInferenceError);

	useEffect(() => {
		const items = JSON.parse(localStorage.getItem("formValues"));
		if (items) {
			setValues(items);
		}
		const datasetName = items.dataset_name;
		dispatch(runGetInference(datasetName));
	}, [dispatch]);

	return (
		<Container maxWidth="xl">
			<Card>
				<CardHeader title={"Inference Visualizer"} />
				{getInferenceStatus === "pending" && <FullScreenLoader />}
				{getInferenceStatus === "succeeded" && (
					<FormValuesContext.Provider value={values}>
						<Panel />
					</FormValuesContext.Provider>
				)}
				{getInferenceStatus === "failed" && (
					<ErrorComponent message={getInferenceError as string} />
				)}
			</Card>
		</Container>
	);
};

export default InferenceVisualizer;
