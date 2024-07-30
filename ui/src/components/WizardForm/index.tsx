import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { decrement, increment, resets } from "../../store/counter/counterSlice";
import { createContext, useState } from "react";
import { Button, Card, Container } from "@mui/material";

import "./styles.scss";
import { DialogComponent } from "./components/DialogComponent";
import { runPipeline } from "../../store/pipeline/pipelineSlice";

export const FormValuesContext = createContext(null);
export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const dispatch = useDispatch();

	const [open, setOpen] = useState(false);

	const handleClickOpen = () => {
		setOpen(true);
	};

	const resetPage = (form) => {
		form.reset();
		dispatch(resets());
	};

	const onSubmit = async (values: object) => {
		dispatch(runPipeline(values));
		handleClickOpen();
	};

	const handleNext = (values) => {
		if (values.data_type === "medical" && count === 4) {
			dispatch(increment()); // Move to 5 (SpatioTemporalGeneralization)
			dispatch(increment()); // Move to 6 (Generalization)
		} else {
			dispatch(increment());
		}
	};

	const handlePrevious = (values) => {
		if (values.data_type === "medical" && count === 6) {
			dispatch(decrement()); // Move to 5 (SpatioTemporalGeneralization)
			dispatch(decrement()); // Move to 4 (Pseudonymization)
		} else {
			dispatch(decrement());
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
				<Card>
					<Form
						onSubmit={onSubmit}
						render={({
							handleSubmit,
							form,
							submitting,
							pristine,
							values,
						}) => (
							<form onSubmit={handleSubmit}>
								<FormValuesContext.Provider value={values}>
									<SwitchComponent />
									<DialogComponentContext.Provider value={open}>
										<DialogComponent setOpen={setOpen} />
									</DialogComponentContext.Provider>
								</FormValuesContext.Provider>

								<div className="buttons">
									{count > 1 ? (
										<Button
											variant="contained"
											disableElevation
											onClick={() => handlePrevious(values)}
										>
											Previous
										</Button>
									) : null}

									{count === 1 ? null : (
										<>
											<Button
												variant="contained"
												color="secondary"
												disableElevation
												onClick={() => resetPage(form)}
											>
												Reset
											</Button>

											<Button
												variant="contained"
												color="success"
												type="submit"
												disableElevation
												disabled={submitting || pristine}
											>
												Submit
											</Button>
										</>
									)}

									{(values.data_type === "spatioTemporal" && count === 5) ||
										(values.data_type === "medical" && count === 6) ||
										count >= 7 ||
										count === 2 ? null : (
										<Button
											onClick={() => handleNext(values)}
											variant="contained"
											disableElevation
											disabled={count === 1 ? submitting || pristine : false}
										>
											{count === 1 ? "Next" : "Skip / Next"}
										</Button>
									)}
								</div>
								<pre>{JSON.stringify(values, null, 2)}</pre>
							</form>
						)}
					/>
				</Card>
			</Container>
		</>
	);
};
