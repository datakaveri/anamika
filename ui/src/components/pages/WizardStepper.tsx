import { Stepper, Step, StepLabel, Box } from "@mui/material";

const STAGES = [
	{ label: "Technique", match: (count: number) => count === 2 },
	{ label: "Data Source", match: (count: number) => count >= 3 && count <= 5 },
	{
		label: "Configure",
		match: (count: number, isDPFlow: boolean) =>
			isDPFlow ? count === 6 || count === 7 : count === 6,
	},
	{
		// Verification and the run are one decision now: accepting the
		// attestation is what starts the job, and the encryption step that
		// follows only reports progress. Two stages here would advertise a
		// choice the user is no longer asked to make.
		label: "Verify & Run",
		match: (count: number, isDPFlow: boolean) =>
			isDPFlow ? count === 8 || count === 9 : count === 7 || count === 8,
	},
	{
		label: "Output",
		match: (count: number, isDPFlow: boolean) => (isDPFlow ? count === 10 : count === 9),
	},
] as const;

type WizardStepperProps = {
	count: number;
	isDPFlow: boolean;
};

/**
 * Orientation chrome for the wizard (counts 2-10), shared by every step so a
 * page never renders as an isolated block with no sense of where it sits in
 * the flow. Purely presentational — it reads `count`/`isDPFlow`, it never
 * dispatches anything, so it cannot desync the step-jump logic each page
 * already owns (see LocalDataSelector's handleNext/handlePrevious).
 */
const WizardStepper = ({ count, isDPFlow }: WizardStepperProps) => {
	if (count < 2 || count > 10) return null;

	const activeIndex = STAGES.findIndex((stage) => stage.match(count, isDPFlow));

	return (
		<Box
			component="aside"
			sx={{
				flex: "0 0 180px",
				width: 180,
				position: "sticky",
				top: 130,
				alignSelf: "flex-start",
				display: { xs: "none", md: "block" },
			}}
		>
			<Stepper activeStep={activeIndex} orientation="vertical">
				{STAGES.map((stage) => (
					<Step key={stage.label}>
						<StepLabel>{stage.label}</StepLabel>
					</Step>
				))}
			</Stepper>
		</Box>
	);
};

export default WizardStepper;
