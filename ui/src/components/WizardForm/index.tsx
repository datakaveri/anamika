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

	const resetPage = (form) => {
		form.reset();
		dispatch(resets());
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
													onClick={() => {
														// if (
														// 	count !== 6 &&
														// 	count !== 9
														// ) {
														// 	dispatch(
														// 		decrement({
														// 			data_type:
														// 				values.data_type,
														// 		})
														// 	);
														// } else if (
														// 	count === 6
														// ) {
														// 	dispatch(
														// 		incrementByAmount(
														// 			3
														// 		)
														// 	);
														// } else if (
														// 	count === 9
														// ) {
														// 	if (
														// 		values.operations.includes(
														// 			"dp"
														// 		)
														// 	) {
														// 		dispatch(
														// 			incrementByAmount(
														// 				5
														// 			)
														// 		);
														// 	} else if (
														// 		values.operations.includes(
														// 			"k_anonymize"
														// 		)
														// 	) {
														// 		dispatch(
														// 			decrement({
														// 				data_type:
														// 					values.data_type,
														// 			})
														// 		);
														// 	}
														// }
														dispatch(decrement());
													}}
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
											{count < 9 &&
												count !== 2 &&
												count !== 3 &&
												count !== 5 &&
												count !== 8 && (
													<Button
														onClick={() => {
															dispatch(
																increment()
															);
														}}
														variant="contained"
														disableElevation
													>
														Next
													</Button>
												)}
											{count === 3 &&
											values["data_type"] ? (
												<Button
													onClick={() => {
														if (
															values.operations.includes(
																"k_anonymize"
															)
														) {
															dispatch(
																incrementByAmount(
																	5
																)
															);
														} else {
															dispatch(
																increment()
															);
														}
													}}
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
