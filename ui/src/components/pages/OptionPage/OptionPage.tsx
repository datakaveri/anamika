import { Box, Paper, Typography } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useContext, useEffect, useState } from "react";
import { FormControlContext } from "@/components/pages";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import NoAccountsIcon from "@mui/icons-material/NoAccounts";
import SecurityIcon from "@mui/icons-material/Security";

const OptionPage = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const [selectedBlock, setSelectedBlock] = useState("aggregation");
	const [popupOpen, setPopupOpen] = useState(false);
	const [popupPos, setPopupPos] = useState({ top: 24, left: 24 });
	const blockCardSx = {
		p: 2,
		textAlign: "center",
		borderRadius: "16px",
		background: "#ffffff",
		transition: "all 0.3s ease",
		"&:hover": {
			transform: "translateY(-4px)",
			boxShadow: "0 12px 30px rgba(0,0,0,0.12)",
		},
	} as const;
	const anonymisationBlocks = [
		{ id: "suppression", label: "Suppression" },
		{ id: "pseudonymisation", label: "Pseudonymisation" },
		{ id: "masking", label: "Masking" },
		{ id: "hashing", label: "Hashing" },
		{ id: "fpe", label: "Format Preserving Encryption" },
		{ id: "k_anonymisation", label: "K-anonymisation" },
	] as const;
	const samples: Record<string, { title: string; content: string }> = {
		left_tee: {
			title: "K-Anon TEE Runtime",
			content:
				"Data processing executes inside isolated memory with attestation verified before key access.",
		},
		right_tee: {
			title: "DP TEE Runtime",
			content:
				"DP query execution runs inside the enclave with in-memory clipping, noise addition, and strict key-access policy.",
		},
		aggregation: {
			title: "Aggregation Example",
			content:
				"Step 1: Group records by privacy unit (item/user).\nStep 2: Compute the true statistic before noise.\nExample: raw ages [20, 30, 45] -> true mean 31.67",
		},
		sensitivity: {
			title: "Sensitivity + Noise Example",
			content:
				"Step 1: Compute query sensitivity from bounds and privacy level.\nStep 2: Sample Laplace noise using sensitivity/epsilon.\nExample: true mean 31.67 + Laplace noise(-1.73) -> noisy mean 29.94",
		},
		rounding: {
			title: "Rounding / Clipping Example",
			content:
				"Step 1: Round noisy output to expected type.\nStep 2: Clip to configured domain for safe release.\nExample: 29.94 -> 30, then clip to [0, 100]",
		},
		input_blob: {
			title: "Input Blob Example",
			content:
				'synthetic_profiles.csv.enc\n{\n  "rows": 100000,\n  "columns": ["Age", "Gender", "PIN Code", "Disease"]\n}',
		},
		key_vault: {
			title: "Input Key Vault Example",
			content:
				'Managed keys in vault:\n- data_encryption_key\n- key_encryption_key\nAccess: managed identity + enclave attestation',
		},
		output_key_vault: {
			title: "Output Key Vault Example",
			content:
				'Output keys received from TEE:\n- output encryption key',
		},
		output_blob: {
			title: "Output Blob Example",
			content:
				'Output/\n- status\n- query output\n- anonymized dataset',
		},
		suppression: {
			title: "Suppression Example",
			content: "Aadhaar: 3421-XXXX-9087 -> removed column from output",
		},
		pseudonymisation: {
			title: "Pseudonymisation Example",
			content: "user_123456 -> usr_f7a21 (mapping kept securely)",
		},
		masking: {
			title: "Masking Example",
			content: "10-05-2002 -> **-**-2002",
		},
		hashing: {
			title: "Hashing Example",
			content: "abc@example.com -> 7b77f4... (SHA-256 + salt)",
		},
		fpe: {
			title: "FPE Example",
			content: "Card: 4539123412341234 -> 9281745632104567 (same format)",
		},
		k_anonymisation: {
			title: "K-anonymisation Example",
			content: "Age: 34, PIN: 560001 -> Age: 30-40, PIN: 5600** (k=5 group)",
		},
	};
	const currentSample = samples[selectedBlock] || samples.aggregation;
	const handleBlockClick = (id: string, event?: { currentTarget: Element }) => {
		setSelectedBlock(id);
		if (event?.currentTarget) {
			const rect = event.currentTarget.getBoundingClientRect();
			const popupWidth = 420;
			const margin = 12;
			const leftCandidate = rect.right + margin;
			const maxLeft = window.innerWidth - popupWidth - 12;
			const left = Math.max(12, Math.min(leftCandidate, maxLeft));
			const top = Math.max(12, Math.min(rect.top, window.innerHeight - 220));
			setPopupPos({ top, left });
		}
		setPopupOpen(true);
	};
	useEffect(() => {
		if (!popupOpen) return;
		const timer = window.setTimeout(() => setPopupOpen(false), 1800);
		return () => window.clearTimeout(timer);
	}, [popupOpen, selectedBlock]);
	const clickableSx = (id: string) => ({
		cursor: "pointer",
		border:
			selectedBlock === id
				? "2px solid rgba(37, 99, 235, 0.5)"
				: "2px solid transparent",
	});

	return (
		<Box sx={{ p: 3 }}>
			<Box textAlign="center" mb={4}>
				<Typography variant="h5" fontWeight="bold" sx={{ color: "#1e3a8a" }}>
					Choose a {" "}
					<Box component="span" sx={{ color: "#f59e0b" }}>
						De-identification {" "}
					</Box>
					Technique
				</Typography>
			</Box>

			<Box
				sx={{
					width: 1260,
					height: 92,
					mx: "auto",
					mb: 5,
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					gap: "20px",
					position: "relative",
				}}
			>
				<svg
					style={{
						position: "absolute",
						top: -64,
						left: 0,
						width: "100%",
						height: 70,
						pointerEvents: "none",
						overflow: "visible",
					}}
					viewBox="0 0 1260 70"
					preserveAspectRatio="none"
				>
					<defs>
						<marker
							id="headingArrow"
							markerWidth="10"
							markerHeight="10"
							refX="6"
							refY="3"
							orient="auto"
							markerUnits="strokeWidth"
						>
							<path d="M0,0 L0,6 L9,3 z" fill="#64748b" />
						</marker>
					</defs>
					<line x1="630" y1="27" x2="630" y2="46" stroke="#64748b" strokeWidth="2.2" />
					<polyline
						points="630,46 409,46 409,70"
						fill="none"
						stroke="#64748b"
						strokeWidth="2.2"
						markerEnd="url(#headingArrow)"
					/>
					<polyline
						points="630,46 890,46 890,70"
						fill="none"
						stroke="#64748b"
						strokeWidth="2.2"
						markerEnd="url(#headingArrow)"
					/>
				</svg>
				<CustomButton
					className="arch-choice-btn"
					startIcon={<NoAccountsIcon />}
					onClick={() => {
						form.change("operations", []);
						dispatch(incrementByAmount(3));
					}}
				>
					Anonymisation
				</CustomButton>
				<CustomButton
					className="arch-choice-btn"
					startIcon={<AdminPanelSettingsIcon />}
					onClick={() => {
						form.change("operations", ["dp"]);
						dispatch(incrementByAmount(4));
					}}
				>
					Differential Privacy
				</CustomButton>
			</Box>

			<Box
				sx={{
					maxWidth: 1220,
					height: 760,
					mx: "auto",
					position: "relative",
				}}
			>
				<Box
					sx={{
						position: "absolute",
						top: 150,
						left: 180,
						width: 420,
						height: 420,
						border: "2px solid #6b97d8",
						borderRadius: "20px",
						background:
							"radial-gradient(circle at 25% 20%, rgba(125, 211, 252, 0.24), transparent 45%), linear-gradient(145deg, #f8fafc, #eef2f7)",
						backgroundImage: `
							linear-gradient(to right, #e8edf3 1px, transparent 1px),
							linear-gradient(to bottom, #e8edf3 1px, transparent 1px)
						`,
						backgroundSize: "40px 40px",
						p: 3,
						boxShadow:
							"0 0 0 1px rgba(125, 211, 252, 0.35), 0 16px 42px rgba(15, 23, 42, 0.16)",
						overflow: "visible",
					}}
					onClick={(event) => handleBlockClick("left_tee", event)}
				>
					<Box
						sx={{
							position: "absolute",
							inset: 10,
							border: "1px dashed rgba(37, 99, 235, 0.45)",
							borderRadius: "14px",
							boxShadow:
								"inset 0 0 16px rgba(37, 99, 235, 0.10), inset 0 0 0 1px rgba(255,255,255,0.45)",
							pointerEvents: "none",
						}}
					/>
					<Box
						position="absolute"
						top="8px"
						right="12px"
						display="flex"
						alignItems="center"
						gap={0.5}
						px={1.5}
						py={0.4}
						bgcolor="#0f172a"
						color="#e2e8f0"
						borderRadius="12px"
						fontSize="11px"
						fontWeight={700}
						boxShadow={3}
					>
						<SecurityIcon sx={{ fontSize: 13 }} />
						Trusted Execution
					</Box>
					<Box
						sx={{
							position: "absolute",
							top: 72,
							left: 32,
							width: 350,
							height: 250,
							border: "1px solid #93c5fd",
							borderRadius: "12px",
							p: 3,
							background: "linear-gradient(135deg, #e0f2fe, #f0f9ff)",
							boxShadow: "0 6px 20px rgba(59, 130, 246, 0.10)",
						}}
					>
						<Typography variant="subtitle1" fontWeight="bold" mb={2}>
							Anonymisation Techniques
						</Typography>
						<Box
							sx={{
								display: "grid",
								gridTemplateColumns: "1fr 1fr",
								gap: 2,
							}}
						>
							{anonymisationBlocks.map((block) => (
								<Paper
									key={block.id}
									elevation={2}
									onClick={(event) => {
										event.stopPropagation();
										handleBlockClick(block.id, event);
									}}
									sx={{
										p: 1,
										borderRadius: "10px",
										fontSize: "0.74rem",
										fontWeight: 600,
										textAlign: "center",
										background:
											"linear-gradient(135deg, #ffffff, #f8fbff)",
										...clickableSx(block.id),
									}}
								>
									{block.label}
								</Paper>
							))}
						</Box>
					</Box>
				</Box>

				<Box
					sx={{
						position: "absolute",
						top: 150,
						left: 660,
						width: 420,
						height: 420,
						border: "2px solid #6b97d8",
						borderRadius: "20px",
						background:
							"radial-gradient(circle at 75% 20%, rgba(196, 181, 253, 0.24), transparent 45%), linear-gradient(145deg, #f8fafc, #eef2f7)",
						backgroundImage: `
							linear-gradient(to right, #e8edf3 1px, transparent 1px),
							linear-gradient(to bottom, #e8edf3 1px, transparent 1px)
						`,
						backgroundSize: "40px 40px",
						p: 3,
						boxShadow:
							"0 0 0 1px rgba(125, 211, 252, 0.35), 0 16px 42px rgba(15, 23, 42, 0.16)",
						overflow: "visible",
					}}
					onClick={(event) => handleBlockClick("right_tee", event)}
				>
					<Box
						sx={{
							position: "absolute",
							inset: 10,
							border: "1px dashed rgba(124, 58, 237, 0.45)",
							borderRadius: "14px",
							boxShadow:
								"inset 0 0 16px rgba(124, 58, 237, 0.10), inset 0 0 0 1px rgba(255,255,255,0.45)",
							pointerEvents: "none",
						}}
					/>
					<Box
						position="absolute"
						top="8px"
						right="12px"
						display="flex"
						alignItems="center"
						gap={0.5}
						px={1.5}
						py={0.4}
						bgcolor="#0f172a"
						color="#e2e8f0"
						borderRadius="12px"
						fontSize="11px"
						fontWeight={700}
						boxShadow={3}
					>
						<SecurityIcon sx={{ fontSize: 13 }} />
						Trusted Execution
					</Box>
					<Paper
						elevation={4}
						onClick={(event) => {
							event.stopPropagation();
							handleBlockClick("aggregation", event);
						}}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 74,
							left: 30,
							width: 360,
							background:
								"linear-gradient(135deg, #ede9fe, #f5f3ff)",
							...clickableSx("aggregation"),
						}}
					>
						Aggregation
					</Paper>
					<Paper
						elevation={4}
						onClick={(event) => {
							event.stopPropagation();
							handleBlockClick("sensitivity", event);
						}}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 168,
							left: 30,
							width: 360,
							background:
								"linear-gradient(135deg, #ede9fe, #f5f3ff)",
							...clickableSx("sensitivity"),
						}}
					>
						Sensitivity Computation + Noise Addition
					</Paper>
					<Paper
						elevation={4}
						onClick={(event) => {
							event.stopPropagation();
							handleBlockClick("rounding", event);
						}}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 262,
							left: 30,
							width: 360,
							background:
								"linear-gradient(135deg, #ede9fe, #f5f3ff)",
							...clickableSx("rounding"),
						}}
					>
						Rounding / Clipping
					</Paper>
				</Box>

				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("input_blob", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 0,
						left: 500,
						width: 220,
						background: "linear-gradient(135deg, #fff7ed, #ffedd5)",
						...clickableSx("input_blob"),
					}}
				>
					Input Blob
				</Paper>
				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("key_vault", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 80,
						left: 500,
						width: 220,
						background: "linear-gradient(135deg, #ecfdf5, #d1fae5)",
						...clickableSx("key_vault"),
					}}
				>
					Input Key Vault
				</Paper>

				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("output_blob", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 600,
						left: 500,
						width: 220,
						background: "linear-gradient(135deg, #eef2ff, #e0e7ff)",
						...clickableSx("output_blob"),
					}}
				>
					Output Blob
				</Paper>
				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("output_key_vault", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 670,
						left: 500,
						width: 220,
						background: "linear-gradient(135deg, #ecfdf5, #bbf7d0)",
						...clickableSx("output_key_vault"),
					}}
				>
					Output Key Vault
				</Paper>

				<svg
					style={{
						position: "absolute",
						inset: 0,
						width: "100%",
						height: "100%",
						pointerEvents: "none",
						overflow: "visible",
					}}
					viewBox="0 0 1220 760"
					preserveAspectRatio="none"
				>
					<defs>
						<marker
							id="arrow"
							markerWidth="10"
							markerHeight="10"
							refX="6"
							refY="3"
							orient="auto"
							markerUnits="strokeWidth"
						>
							<path d="M0,0 L0,6 L9,3 z" fill="#64748b" />
						</marker>
						<linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="100%">
							<stop offset="0%" stopColor="#475569" />
							<stop offset="100%" stopColor="#0f172a" />
						</linearGradient>
					</defs>

					{/* direct flow arrows from choice blocks center-bottom to TEE center-top */}
					<line className="arrow" x1="390" y1="-39" x2="390" y2="140" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<line className="arrow" x1="870" y1="-39" x2="870" y2="140" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />

					{/* DP internal aligned arrows (center-bottom to center-top) */}
					<line className="arrow" x1="870" y1="286" x2="870" y2="318" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />
					<line className="arrow" x1="870" y1="380" x2="870" y2="412" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />

					{/* shared input/key to both TEEs with orthogonal center-edge paths */}
					<polyline className="arrow" points="500,30 390,30 390,140" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<polyline className="arrow" points="720,30 870,30 870,140" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />

					<polyline className="arrow" points="500,110 390,110 390,140" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<polyline className="arrow" points="720,110 870,110 870,140" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />

					{/* two outputs into shared output blob (center-bottom to center-top) */}
					<polyline className="arrow" points="390,570 390,630 490,630" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<polyline className="arrow" points="870,570 870,630 730,630" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />

					{/* keys from TEEs to output key vault (center-bottom to center-top) */}
					<polyline className="arrow" points="390,570 390,710 490,710" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<polyline className="arrow" points="870,570 870,710 730,710" fill="none" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
				</svg>
			</Box>

			<Paper
				elevation={8}
				sx={{
					position: "fixed",
					top: popupPos.top,
					left: popupPos.left,
					width: 420,
					maxWidth: "calc(100vw - 48px)",
					p: 2,
					borderRadius: "14px",
					background: "linear-gradient(135deg, #ffffff, #f8fafc)",
					border: "1px solid #dbe4f0",
					zIndex: 1600,
					opacity: popupOpen ? 1 : 0,
					transform: popupOpen
						? "translateY(0)"
						: "translateY(14px)",
					pointerEvents: popupOpen ? "auto" : "none",
					transition: "all 0.22s ease",
				}}
			>
				<Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
					{currentSample.title}
				</Typography>
				<Box
					component="pre"
					sx={{
						m: 0,
						p: 1.5,
						borderRadius: "10px",
						backgroundColor: "#0b1220",
						color: "#dbeafe",
						fontSize: "0.78rem",
						whiteSpace: "pre-wrap",
						border: "1px solid #1e293b",
					}}
				>
					{currentSample.content}
				</Box>
			</Paper>
		</Box>
	);
};

export default OptionPage;
