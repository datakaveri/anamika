import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { createContext } from "react";
import { Card, Container, Typography } from "@mui/material";
import "./styles.scss";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
import FullScreenLoader from "../FullScreenLoader/FullScreenLoader";
import { FormApi } from "final-form";

export const FormValuesContext = createContext(null);
export const FormControlContext = createContext<FormApi>(null);

export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const pipelineStatus = useSelector(getPipelineStatus);

	const onSubmit = async () => {};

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
							//submitting,
							//pristine,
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
									<div
										style={{
											display: "flex",
											justifyContent: "center",
										}}
									>
										{count === 4 &&
											values?.[`${values.data_type}`]
												?.differential_privacy
												?.dp_query &&
											values?.[`${values.data_type}`]
												?.differential_privacy
												?.dp_output_attribute &&
											values?.[`${values.data_type}`]
												?.spatial_generalize
												?.filter_attribute_by && (
												<>
													{values?.[
														`${values.data_type}`
													]?.differential_privacy
														?.dp_query ===
													"count" ? (
														<Typography variant="h5">
															Compute Count Above
															Threshold for speed
															for a type H3 and
															Timeslot (HAT)
														</Typography>
													) : values?.[
															`${values.data_type}`
													  ]?.differential_privacy
															?.dp_query ===
													  "mean" ? (
														<Typography variant="h5">
															Compute Mean for
															speed for a type H3
															and Timeslot (HAT)
														</Typography>
													) : null}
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
