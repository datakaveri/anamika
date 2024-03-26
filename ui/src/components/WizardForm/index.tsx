import React from "react";
import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { decrement, increment } from "../../store/counter/counterSlice";
import { createContext } from "react";
import axios from "axios";
import { Button, Card, Container, Dialog, DialogTitle, DialogContent } from "@mui/material";
import BarChart from "./BarChart";

import "./styles.scss";

const onSubmit = async (values: any) => {
	const final = {};

	// Loop through each field in the JSON object
	for (let key in values) {
		if (values.hasOwnProperty(key)) {
			if (!isNaN(parseFloat(values[key]))) {
				// Convert the string value to a number
				final[key] = parseFloat(values[key]); // Using parseFloat for decimal numbers, use parseInt for integers
			} else {
				final[key] = values[key];
			}
		}
	}

	console.log(final);

	const final2 = {
		suppress: [
			"Patient ID",
			"Date of Birth",
			"Gender",
			"Address",
			"ZIP Code",
			"Medication",
			"Lab Results",
		],
		pseudonymize: "Name",
		generalize: "Age",
		k: 1000,
		min_bin_value: 0,
		max_bin_value: 101,
	};

	axios
		.post("http://127.0.0.1:5000/run_pipeline", final2)
		.then((res) => {
			console.log(res.data);
			// Open Dialog with BarChart
			setOpen(true);
		});
};

export const FormValuesContext = createContext(null);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const dispatch = useDispatch();
	const [open, setOpen] = React.useState(false);

	const handleClose = () => {
		setOpen(false);
	};

	return (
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
					}) => {
						return (
							<form onSubmit={handleSubmit}>
								<FormValuesContext.Provider value={values}>
									<SwitchComponent />
								</FormValuesContext.Provider>

								<div className="buttons">
									{count > 1 ? (
										<Button
											variant="contained"
											disableElevation
											onClick={() =>
												dispatch(decrement())
											}
										>
											Previous
										</Button>
									) : null}

									{/* {count === 5 ? ( */}
									<Button
										variant="contained"
										color="success"
										type="submit"
										disableElevation
										disabled={submitting || pristine}
									>
										Submit
									</Button>
									{/* ) : ( */}
									<Button
										onClick={() => dispatch(increment())}
										variant="contained"
										disableElevation
									>
										Skip / Next
									</Button>
									{/* )} */}
								</div>
								<pre>{JSON.stringify(values, 0, 2)}</pre>

								<Dialog open={open} onClose={handleClose}>
									<DialogTitle>Bar Chart</DialogTitle>
									<DialogContent>
										
									</DialogContent>
								</Dialog>
							</form>
						);
					}}
				/>
			</Card>
		</Container>
	);
}
