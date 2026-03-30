import { ElementType, useEffect, useMemo, useState } from "react";
import { Box, Button, Card, CardContent, Typography } from "@mui/material";
import { useNavigate } from "react-router-dom";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DescriptionIcon from "@mui/icons-material/Description";
import ComputerIcon from "@mui/icons-material/Computer";
import HubIcon from "@mui/icons-material/Hub";
import SecurityIcon from "@mui/icons-material/Security";
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser";
import StorageIcon from "@mui/icons-material/Storage";
import KeyIcon from "@mui/icons-material/Key";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import "./SpiderOverview.scss";

type BlockId = "ui" | "mw" | "tee" | "maa" | "input_blob" | "key_vault" | "output_blob";

type FlowStep = {
	from: BlockId;
	to: BlockId;
	description: string;
	payloadLabel: string;
	showInWorkflow?: boolean;
};

const blockMeta: Record<
	BlockId,
	{
		label: string;
		subtitle: string;
		icon: ElementType;
		x: number;
		y: number;
		type?: "tee" | "blob" | "service";
	}
> = {
	ui: { label: "UI", subtitle: "Client Layer", icon: ComputerIcon, x: 2, y: 10, type: "service" },
	mw: { label: "MW", subtitle: "Middleware", icon: HubIcon, x: 32, y: 28, type: "service" },
	tee: { label: "TEE", subtitle: "Trusted Runtime", icon: SecurityIcon, x: 56, y: 10, type: "tee" },
	maa: { label: "MAA", subtitle: "Attestation", icon: VerifiedUserIcon, x: 87, y: 28, type: "service" },
	input_blob: { label: "Input Blob", subtitle: "Encrypted Data", icon: StorageIcon, x: 22, y: 66, type: "blob" },
	key_vault: { label: "Key Vault", subtitle: "Secrets", icon: KeyIcon, x: 42, y: 66, type: "blob" },
	output_blob: { label: "Output Blob", subtitle: "Results", icon: Inventory2Icon, x: 76, y: 66, type: "blob" },
};

const blockBottomOffset: Record<BlockId, number> = {
	ui: 20,
	mw: 17,
	tee: 33,
	maa: 17,
	input_blob: 17,
	key_vault: 17,
	output_blob: 18,
};

const flowSteps: FlowStep[] = [
	{
		from: "ui",
		to: "ui",
		description: "Config for application is generated on UI using sample data.",
		payloadLabel: "1.Config.json",
	},
	{
		from: "ui",
		to: "mw",
		description: "User submits request to run the computation to MW.",
		payloadLabel: "2. Run Request",
	},
	{
		from: "mw",
		to: "tee",
		description: "MW calls /deploy endpoint of TEE.",
		payloadLabel: "3. Deploy Request",
	},
	{
		from: "tee",
		to: "maa",
		description: "TEE generates attestation report and sends it to MAA.",
		payloadLabel: "4. Attestation Report",
	},
	{
		from: "maa",
		to: "tee",
		description:
			"MAA verifies the report. JWT is returned to TEE, then middleware, and forwarded to UI.",
		payloadLabel: "5. JWT Token",
	},
	{
		from: "tee",
		to: "mw",
		description: "MAA verifies the report. JWT is returned to TEE, then middleware, and forwarded to UI.",
		payloadLabel: "5. JWT Token",
		showInWorkflow: false,
	},
	{
		from: "mw",
		to: "ui",
		description: "MAA verifies the report. JWT is returned to TEE, then middleware, and forwarded to UI.",
		payloadLabel: "5. JWT Token",
		showInWorkflow: false,
	},
	{
		from: "ui",
		to: "tee",
		description:
			"UI verifies JWT, fetches TEE public key, encrypts config/blob URLs with symmetric key, then encrypts symmetric key with TEE public key.",
		payloadLabel: "6. Encrypted Bundle",
	},
	{
		from: "tee",
		to: "tee",
		description: "Encrypted bundle is sent to TEE and decrypted inside TEE.",
		payloadLabel: "7. Decrypted Config and URLs",
	},
	{
		from: "tee",
		to: "input_blob",
		description: "TEE requests the encrypted input data from Input Blob using the URL in config.",
		payloadLabel: "8. Request for Encrypted Input Data",
	},
	{
		from: "input_blob",
		to: "tee",
		description: "Encrypted data is fetched from Input Blob.",
		payloadLabel: "9. Encrypted Input Data",
	},
	{
		from: "tee",
		to: "key_vault",
		description: "TEE requests decryption key from Key Vault using the URL in config.",
		payloadLabel: "10. Request for Decryption Key",
	},
	{
		from: "key_vault",
		to: "tee",
		description: "Required key is fetched from Key Vault.",
		payloadLabel: "11. Decryption Key",
	},
	{
		from: "tee",
		to: "tee",
		description: "Computation is done inside SPIDEr application in TEE.",
		payloadLabel: "12. Run the Application",
	},
	{
		from: "tee",
		to: "output_blob",
		description: "Output is sent to Output Blob.",
		payloadLabel: "13. Output Result",
	},
];

const STEP_DURATION_MS = 2200;

const SpiderOverview = () => {
	const navigate = useNavigate();
	const [stepIndex, setStepIndex] = useState(0);

	useEffect(() => {
		const timer = window.setInterval(() => {
			setStepIndex((prev) => (prev + 1) % flowSteps.length);
		}, STEP_DURATION_MS);
		return () => window.clearInterval(timer);
	}, []);

	const activeStep = flowSteps[stepIndex];
	const toPos = blockMeta[activeStep.to];
	const workflowSteps = flowSteps.filter((step) => step.showInWorkflow !== false);

	const packetPosition = useMemo(
		() => ({
			left: `${toPos.x + 8}%`,
			top: `${toPos.y + blockBottomOffset[activeStep.to]}%`,
		}),
		[activeStep.to, toPos.x, toPos.y],
	);

	return (
		<Box className="spider-overview-page">
			<Box className="spider-overview-header">
				<Button
					variant="outlined"
					startIcon={<ArrowBackIcon />}
					onClick={() => navigate("/")}
				>
					Back
				</Button>
				<Typography variant="h4" className="spider-overview-title">
					SPIDEr System Flow Overview
				</Typography>
			</Box>

			<Card className="spider-overview-diagram-card">
				<CardContent>
					<Box className="spider-overview-diagram">
						{(Object.keys(blockMeta) as BlockId[]).map((blockId) => {
							const block = blockMeta[blockId];
							const BlockIcon = block.icon;
							const isActive = blockId === activeStep.from || blockId === activeStep.to;
							return (
								<Box
									key={blockId}
									className={`spider-block block-${blockId} ${block.type || ""} ${isActive ? "active" : ""}`}
									sx={{ left: `${block.x}%`, top: `${block.y}%` }}
								>
									<Box className="spider-block-header">
										<Box className="spider-block-icon-wrap">
											<BlockIcon className="spider-block-icon" />
										</Box>
										<Typography variant="subtitle2" fontWeight={700}>
											{block.label}
										</Typography>
									</Box>
									<Typography className="spider-block-subtitle">
										{block.subtitle}
									</Typography>
									{blockId === "tee" && (
										<Box className="tee-app-box">
											<Typography variant="caption">Application (SPIDEr)</Typography>
										</Box>
									)}
								</Box>
							);
						})}

						<Box className="flow-file" sx={packetPosition}>
							<DescriptionIcon className="flow-file-icon" />
							<Typography variant="caption" className="flow-file-text">
								{activeStep.payloadLabel}
							</Typography>
						</Box>
					</Box>
				</CardContent>
			</Card>

			<Card className="spider-overview-steps-card">
				<CardContent>
					<Typography variant="h6" gutterBottom>
						Workflow Steps
					</Typography>
					{workflowSteps.map((step, index) => (
						<Box
							key={`${step.from}-${step.to}-${index}`}
							className={`overview-step-row ${step === activeStep ? "active" : ""}`}
						>
							<Typography variant="body2">
								<strong>{index + 1}.</strong> {step.description}
							</Typography>
						</Box>
					))}
				</CardContent>
			</Card>
		</Box>
	);
};

export default SpiderOverview;
