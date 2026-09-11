import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { createContext } from "react";
import { Box, Typography } from "@mui/material";
import "./styles.scss";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import { FormApi } from "final-form";
import WizardStepper from "./WizardStepper";
import ParticleNetwork from "@/components/ReusableComponents/ParticleNetwork/ParticleNetwork";

export const FormValuesContext = createContext(null);
export const FormControlContext = createContext<FormApi>(null);

export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const pipelineStatus = useSelector(getPipelineStatus);
	const isLanding = count === 1;
	const isArchitectureView = count === 2;
	const isFormFlow = count >= 3;
	const shellClassName = [
		"app-shell",
		isLanding ? "app-shell--landing" : "",
		isArchitectureView ? "app-shell--architecture" : "",
		isFormFlow ? "app-shell--forms" : "",
	]
		.filter(Boolean)
		.join(" ");

	// const initialValues = {
	// 	medical : {
	// 		allow_record_suppression: false,
	// 	},
	// 	operations: [],
	// }

	const onSubmit = async () => {};

	return (
		<div
			className={shellClassName}
			style={{
				width: "100%",
				marginLeft: "auto",
				marginRight: "auto",
			}}
		>
			{pipelineStatus === "pending" && <FullScreenLoader />}
			{/* Homepage renders its own (see HomePage/Homepage.tsx) — everywhere
			    else shares this one so the "floating graph" isn't a landing-page
			    novelty that vanishes the moment the wizard starts. */}
			{!isLanding && <ParticleNetwork />}
			<Form
				onSubmit={onSubmit}
				render={({ handleSubmit, form, values }) => (
					<form onSubmit={handleSubmit}>
						<Box sx={{ display: "flex", alignItems: "flex-start", gap: 2.5 }}>
							<WizardStepper
								count={count}
								isDPFlow={Boolean(values?.operations?.includes("dp"))}
							/>
							<Box sx={{ flex: 1, minWidth: 0 }}>
								<FormValuesContext.Provider value={values}>
									<FormControlContext.Provider value={form}>
										<SwitchComponent />
									</FormControlContext.Provider>
								</FormValuesContext.Provider>
								{count >= 2 && (
									<div
										style={{
											display: "flex",
											justifyContent: "center",
										}}
									>
										{count === 4 &&
											values?.[`${values.data_type}`]
												?.differential_privacy?.dp_query &&
											values?.[`${values.data_type}`]
												?.differential_privacy
												?.dp_output_attribute &&
											values?.[`${values.data_type}`]
												?.spatial_generalize
												?.filter_attribute_by && (
												<>
													{values?.[`${values.data_type}`]
														?.differential_privacy
														?.dp_query === "count" ? (
														<Typography variant="h5">
															Compute Count Above
															Threshold for speed per H3
															and Timeslot (HAT)
														</Typography>
													) : values?.[`${values.data_type}`]
															?.differential_privacy
															?.dp_query === "mean" ? (
														<Typography variant="h5">
															Compute Mean for Speed per
															H3 and Timeslot (HAT)
														</Typography>
													) : null}
												</>
											)}
									</div>
								)}
							</Box>
						</Box>
					</form>
				)}
			/>
		</div>
	);
};
