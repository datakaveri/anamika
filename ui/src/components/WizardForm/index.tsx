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
import InputValues from "./InputValues/InputValues";
import { getPipelineStatus, runPipeline } from "@/store/pipeline/pipelineSlice";
import FullScreenLoader from "../FullScreenLoader/FullScreenLoader";

export const FormValuesContext = createContext(null);
export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const dispatch = useDispatch();
	const pipelineStatus = useSelector(getPipelineStatus);

	const resetPage = (form) => {
		form.reset();
		dispatch(resets());
	};

	const onSubmit = async (values: object) => {
		dispatch(runPipeline(values));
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
										<SwitchComponent />
									</FormValuesContext.Provider>

									<div className="buttons">
											<>
												{count > 1 && (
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

												{count === 1 ? null : (
													<>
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

														{count !== 3 &&
															count !== 4 &&
															count !== 2 && (
																<Button
																	variant="contained"
																	color="success"
																	type="submit"
																	disableElevation
																	disabled={
																		submitting ||
																		pristine
																	}
																>
																	Submit
																</Button>
															)}
													</>
												)}

												{count < 5 && count !== 2 && (
													<Button
														onClick={() =>
															dispatch(
																increment()
															)
														}
														variant="contained"
														disableElevation
													>
														{count === 1
															? "Next"
															: "Skip / Next"}
													</Button>
												)}
											</>

										{count === 5 && (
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

									<InputValues values={values} />
								</form>
							);
						}}
					/>
				</Card>
			</Container>
		</>
	);
};
