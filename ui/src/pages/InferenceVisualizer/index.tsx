// import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
// import {
// 	getRunInferenceError,
// 	getRunInferenceStatus,
// 	runGetInference,
// } from "@/store/getInference/getInferenceSlice";
// import { Card, CardHeader, Container } from "@mui/material";
// import { useEffect } from "react";
// import { useDispatch, useSelector } from "react-redux";
// import Panel from "./Panel";
// import ErrorComponent from "./ErrorComponent";
// import { getPipelineStatus } from "@/store/teePipeline/teePipelineSlice";

// const InferenceVisualizer = () => {
// 	const dispatch = useDispatch();

// 	const getInferenceStatus = useSelector(getRunInferenceStatus);
// 	const getInferenceError = useSelector(getRunInferenceError);

// 	const pipelineStatus = useSelector(getPipelineStatus);

// 	useEffect(() => {
// 		dispatch(runGetInference());
// 	}, [dispatch, pipelineStatus]);

// 	return (
// 		<Container maxWidth="xl">
// 			<Card>
// 				<CardHeader title={"Inference Visualizer"} />
// 				{getInferenceStatus === "pending" && <FullScreenLoader />}
// 				{getInferenceStatus === "succeeded" && <Panel />}
// 				{getInferenceStatus === "failed" && (
// 					<ErrorComponent message={getInferenceError as string} />
// 				)}
// 				{/*<Panel />*/}
// 			</Card>
// 		</Container>
// 	);
// };

// export default InferenceVisualizer;


import React, { useEffect, useState } from 'react';
import { getInferenceApi } from "../../store/getInference/thunks/getInferenceThunk"; // Adjust the import path as necessary

const InferenceDataPoller = () => {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        const pollInterval = 2000; // Poll every 2 seconds
        let intervalId;

        const startPolling = async () => {
            intervalId = setInterval(async () => {
                try {
                    setLoading(true);
                    const result = await getInferenceApi();
                    if (result) {
                        setData(result);
                        clearInterval(intervalId); // Stop polling
                    }
                } catch (error) {
                    setError(error);
                } finally {
                    setLoading(false);
                }
            }, pollInterval);
        };

        startPolling();

        // Cleanup function to stop polling on component unmount
        return () => clearInterval(intervalId);
    }, []); // Empty dependency array to run only once on mount

    if (loading) return <p>Loading...</p>;
    if (error) return <p>Error loading data: {error.message}</p>;

    return (
        <div>
            <h2>Inference Data</h2>
            <pre>{JSON.stringify(data, null, 2)}</pre>
        </div>
    );

};

export default InferenceDataPoller;
