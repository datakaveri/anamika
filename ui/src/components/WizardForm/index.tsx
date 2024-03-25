import Styles from "./Styles";
import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { decrement, increment } from "../../store/counter/counterSlice";
import { createContext } from "react";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const onSubmit = async (values) => {
	await sleep(300);
	window.alert(JSON.stringify(values, 0, 2));
};

export const FormValuesContext = createContext(null);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const dispatch = useDispatch();

	return (
		<Styles>
			<Form
				initialValues={{
					data_file: "../data/sampleHealthData.json",
					output_option: 1,
				}}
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
									<button
										type="button"
										onClick={() => dispatch(decrement())}
									>
										Previous
									</button>
								) : null}

								{count === 5 ? (
									<button
										type="submit"
										disabled={submitting || pristine}
									>
										Submit
									</button>
								) : (
									<button
										type="button"
										onClick={() => dispatch(increment())}
									>
										Skip / Next
									</button>
								)}
							</div>
							<pre>{JSON.stringify(values, 0, 2)}</pre>
						</form>
					);
				}}
			/>
		</Styles>
	);
};
