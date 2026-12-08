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
						{/* Column below md so the mobile progress bar stacks above
						    the step content instead of trying to sit beside it in
						    a 360px row. Unchanged at md and up. */}
						<Box
							sx={{
								display: "flex",
								flexDirection: { xs: "column", md: "row" },
								// Must stretch in column mode: with flex-start the
								// cross axis is horizontal, so the content column
								// would shrink-wrap to its widest word instead of
								// filling the screen.
								alignItems: { xs: "stretch", md: "flex-start" },
								gap: 2.5,
							}}
						>
							<WizardStepper
								count={count}
								isDPFlow={Boolean(values?.operations?.includes("dp"))}
							/>
							{/* `flex: 1` is `1 1 0%`, which on the column axis would give
							    this a zero height basis. Auto basis below md so the
							    content keeps its intrinsic height, full width so it
							    fills the stacked column. */}
							<Box
								sx={{
									flex: { xs: "1 1 auto", md: 1 },
									width: { xs: "100%", md: "auto" },
									minWidth: 0,
								}}
							>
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
