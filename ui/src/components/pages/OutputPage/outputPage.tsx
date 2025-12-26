import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "@/store/store";
import { fetchOutput, getOutput, getOutputStatus } from "@/store/output/outputSlice";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import { Box, Typography, Alert, CircularProgress, Card, CardContent, CardHeader } from "@mui/material";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { decrement } from "@/store/counter/counterSlice";
import "./outputPage.scss";

const POLLING_INTERVAL = 3000; // 3 seconds

const OutputPage = () => {
	const dispatch = useDispatch<AppDispatch>();
	const output = useSelector(getOutput);
	const status = useSelector(getOutputStatus);

	useEffect(() => {
		// Initial fetch
		dispatch(fetchOutput());
	}, [dispatch]);

	useEffect(() => {
		// Set up polling if status is processing
		if (output?.status !== "processing") {
			return;
		}

		const intervalId = setInterval(() => {
			dispatch(fetchOutput());
		}, POLLING_INTERVAL);

		return () => {
			clearInterval(intervalId);
		};
	}, [dispatch, output?.status]);

	const renderProcessingState = () => (
		<Box sx={{ p: 3 }}>
			<Card>
				<CardContent>
					<Box
						sx={{
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							gap: 2,
						}}
					>
						<CircularProgress />
						<Typography variant="h6" color="primary">
							Processing
						</Typography>
						<Typography variant="body1" color="text.secondary" align="center">
							{output?.message || "Pipeline is still running. Status will be available once processing completes."}
						</Typography>
					</Box>
				</CardContent>
			</Card>
		</Box>
	);

	const renderErrorState = () => {
		if (!output?.error) return null;

		const { error } = output;

		return (
			<Box sx={{ p: 3 }}>
				<Card>
					<CardContent>
						<Alert severity="error" sx={{ mb: 2 }}>
							<Typography variant="h6" gutterBottom>
								{error.message || "An error occurred"}
							</Typography>
							{error.code && (
								<Typography variant="body2" color="text.secondary" gutterBottom>
									Error Code: {error.code}
								</Typography>
							)}
							{error.details && (
								<Box sx={{ mt: 2 }}>
									<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
										Details:
									</Typography>
									<Typography variant="body2" color="text.secondary">
										{error.details}
									</Typography>
								</Box>
							)}
							{error.suggested_fix && (
								<Box sx={{ mt: 2 }}>
									<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
										Suggested Fix:
									</Typography>
									<Typography
										variant="body2"
										component="pre"
										sx={{
											whiteSpace: "pre-wrap",
											wordBreak: "break-word",
											backgroundColor: "rgba(0, 0, 0, 0.05)",
											padding: 2,
											borderRadius: 1,
											marginTop: 1,
										}}
									>
										{error.suggested_fix}
									</Typography>
								</Box>
							)}
						</Alert>
					</CardContent>
				</Card>
			</Box>
		);
	};

	const renderSuccessState = () => {
		if (!output?.preview || !Array.isArray(output.preview) || output.preview.length === 0) {
			return (
				<Box sx={{ p: 3 }}>
					<Typography variant="body1" color="text.secondary">
						No preview data available.
					</Typography>
				</Box>
			);
		}

		return (
			<Box sx={{ p: 3 }}>
				<Typography variant="h5" gutterBottom sx={{ mb: 3 }}>
					Anonymized Output
				</Typography>
				{output.preview_count && (
					<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
						Showing {output.preview_count} rows
					</Typography>
				)}
				<DataTable dataObject={output.preview} numberOfRows={output.preview_count || 10} />
			</Box>
		);
	};

	return (
		<>
			<CardHeader title="SKALD Output" />
			<br />
			{status === "pending" && !output ? (
				<Box
					sx={{
						display: "flex",
						justifyContent: "center",
						alignItems: "center",
						minHeight: "400px",
					}}
				>
					<CircularProgress />
				</Box>
			) : output?.status === "processing" ? (
				renderProcessingState()
			) : output?.status === "error" ? (
				renderErrorState()
			) : output?.status === "success" ? (
				renderSuccessState()
			) : (
				<Box sx={{ p: 3 }}>
					<Typography variant="body1" color="text.secondary">
						No output data available. Please run the pipeline first.
					</Typography>
				</Box>
			)}

			{/* Navigation Buttons */}
			<div className="buttons">
				<CustomButton
					startIcon={<ArrowBackIcon />}
					onClick={() => {
						dispatch(decrement());
					}}
				>
					Previous
				</CustomButton>
			</div>
		</>
	);
};

export default OutputPage;
