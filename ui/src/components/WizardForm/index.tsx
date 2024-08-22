import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import {
	decrement,
	increment,
	incrementByAmount,
	resets,
} from "../../store/counter/counterSlice";
import { createContext, useState } from "react";
import { Button, Card, Container } from "@mui/material";
import "./styles.scss";
import { getPipelineStatus, runPipeline } from "@/store/pipeline/pipelineSlice";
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

	const resetPage = (form) => {
		form.reset();
		dispatch(resets());
	};

	const onSubmit = async (values: object) => {
		dispatch(runPipeline(values));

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
									<FormControlContext.Provider value={form}>
										<FormValuesContext.Provider
											value={values}
										>
											<SwitchComponent />
										</FormValuesContext.Provider>
									</FormControlContext.Provider>

									<div className="buttons">
										<>
											{/* {count > 1 && count !== 6 && ( */}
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
											{/* )} */}

											{count > 1 && count !== 7 && (
												<Button
													variant="contained"
													color="secondary"
													disableElevation
													onClick={() =>
														resetPage(form)
													}
												>
													Reset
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

										{count === 6 && (
											<>
												<Button
													variant="contained"
													color="primary"
													disableElevation
													type="submit"
												>
													Run
												</Button>
												<Button
													variant="contained"
													color="secondary"
													disableElevation
													disabled
												>
													Run in TEE
												</Button>
											</>
										)}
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
