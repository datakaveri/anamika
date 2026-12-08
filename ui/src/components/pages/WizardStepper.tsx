import { Stepper, Step, StepLabel, Box, Typography } from "@mui/material";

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
		<>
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

			{/* Mobile counterpart. The vertical rail above is 180px of fixed
			    width that cannot survive a phone column, so below md it is
			    replaced rather than merely hidden — without this, a five-stage
			    wizard gives a phone user no indication of where they are or how
			    much is left. Labels are dropped for a segmented track plus the
			    current stage name, which is the most that fits legibly at 360px.
			    `md: none` keeps it out of the desktop layout entirely. */}
			<Box
				component="aside"
				aria-label={`Step ${activeIndex + 1} of ${STAGES.length}: ${STAGES[activeIndex]?.label ?? ""}`}
				sx={{
					display: { xs: "block", md: "none" },
					width: "100%",
					mb: 2,
				}}
			>
				<Box
					sx={{
						display: "flex",
						alignItems: "baseline",
						justifyContent: "space-between",
						gap: 1,
						mb: 0.75,
					}}
				>
					<Typography variant="subtitle2" sx={{ fontWeight: 700 }} noWrap>
						{STAGES[activeIndex]?.label ?? ""}
					</Typography>
					<Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
						{activeIndex + 1} of {STAGES.length}
					</Typography>
				</Box>
				<Box sx={{ display: "flex", gap: 0.5 }} aria-hidden>
					{STAGES.map((stage, i) => (
						<Box
							key={stage.label}
							sx={{
								flex: 1,
								height: 4,
								borderRadius: 2,
								bgcolor: i <= activeIndex ? "primary.main" : "divider",
								transition: "background-color 0.25s ease",
							}}
						/>
					))}
				</Box>
			</Box>
		</>
	);
};

export default WizardStepper;
