import { Form, useFormState } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import {
	decrement,
	increment,
	incrementByAmount,
	resets,
} from "../../store/counter/counterSlice";
import { createContext, useEffect, useState } from "react";
import { Button, Card, Container } from "@mui/material";
import "./styles.scss";
import {
	getFormValues,
	getPipelineStatus,
	runPipeline,
} from "@/store/pipeline/pipelineSlice";
import FullScreenLoader from "../FullScreenLoader/FullScreenLoader";
import { getRunDatasetResponseStatus } from "@/store/getDataset/getDatasetSlice";
import { FormApi } from "final-form";

export const FormValuesContext = createContext(null);
export const FormControlContext = createContext<FormApi>(null);
export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const dispatch = useDispatch();
	const pipelineStatus = useSelector(getPipelineStatus);

	const getDatasetResponseStatus = useSelector(getRunDatasetResponseStatus);

	const resetQuery = (form) => {
		form.reset();
		dispatch(incrementByAmount(2));
	};

	const resetDataset = (form) => {
		form.reset();
		dispatch(incrementByAmount(3));
	};

	const onSubmit = async () => {
		dispatch(runPipeline(formValues));

		if (pipelineStatus === "succeeded") {
			dispatch(incrementByAmount(8));
		}
	};

	return (
		<>
			<Container
				fixed
				sx={{
					maxWidth: "80%",
				}}
			>
				{pipelineStatus === "pending" && <FullScreenLoader />}
				<Card>
					<Form
						// initialValues={initialValues}
						onSubmit={onSubmit}
						render={({
							handleSubmit,
							form,
							submitting,
							pristine,
							values,
						}) => {
							return (
								<form onSubmit={handleSubmit}>
									<FormValuesContext.Provider value={values}>
										<FormControlContext.Provider
											value={form}
										>
											<SwitchComponent />
										</FormControlContext.Provider>
									</FormValuesContext.Provider>

									<div className="buttons">
										<>
											{count > 2 && (
												<Button
													variant="contained"
													disableElevation
													onClick={() =>
														dispatch(
															decrement({
																data_type:
																	values.data_type,
															})
														)
													}
												>
													Previous
												</Button>
											)}

											{count > 2 && (
												<Button
													variant="contained"
													color="secondary"
													disableElevation
													onClick={() =>
														resetQuery(form)
													}
												>
													Reset Query
												</Button>
											)}

											{count > 3 && (
												<Button
													variant="contained"
													color="secondary"
													disableElevation
													onClick={() =>
														resetDataset(form)
													}
												>
													Reset Dataset
												</Button>
											)}

											{count < 7 &&
												count !== 2 &&
												count !== 3 && (
													<Button
														onClick={() =>
															dispatch(
																increment()
															)
														}
														variant="contained"
														disableElevation
													>
														Next
													</Button>
												)}
											{count === 3 &&
											getDatasetResponseStatus ===
												"succeeded" ? (
												<Button
													onClick={() =>
														dispatch(increment())
													}
													variant="contained"
													disableElevation
												>
													Next
												</Button>
											) : null}
										</>
									</div>
								</form>
							);
						}}
					/>
				</Card>
			</Container>
		</>
	);
};
