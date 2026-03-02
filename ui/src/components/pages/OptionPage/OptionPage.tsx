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
	const [selectedBlock, setSelectedBlock] = useState("dp_config");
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
		tee: {
			title: "TEE Runtime",
			content:
				"Data processing executes inside isolated memory with attestation verified before key access.",
		},
		anon_config: {
			title: "Anonymisation Config Sample",
			content:
				'{\n  "operations": ["suppress", "masking", "k_anonymize"],\n  "suppress": ["PAN", "Aadhaar"],\n  "k_anonymize": { "k": 5 }\n}',
		},
		dp_config: {
			title: "DP Config Sample",
			content:
				'{\n  "operations": ["dp"],\n  "level": "user",\n  "queries": [{ "query": "mean", "attribute": "Age", "epsilon": 0.5 }]\n}',
		},
		aggregation: {
			title: "Aggregation Example",
			content: "Raw ages [20, 30, 45] -> true mean 31.67",
		},
		sensitivity: {
			title: "Sensitivity + Noise Example",
			content: "true mean 31.67 + Laplace noise(-1.73) -> noisy mean 29.94",
		},
		rounding: {
			title: "Rounding / Clipping Example",
			content: "29.94 -> 30 (rounded), then clipped to configured range [0, 100]",
		},
		input_blob: {
			title: "Input Blob Example",
			content:
				'synthetic_profiles.csv.enc\n{\n  "rows": 100000,\n  "columns": ["Age", "Gender", "PIN Code", "Disease"]\n}',
		},
		key_vault: {
			title: "Key Vault Example",
			content:
				'Managed keys in vault:\n- data_encryption_key\n- key_encryption_key\nAccess: managed identity + enclave attestation',
		},
		output_blob: {
			title: "Output Blob Example",
			content:
				'output-data/\n- status.json\n- multi_query.json\n- anonymized_dataset.csv',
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
	const currentSample = samples[selectedBlock] || samples.dp_config;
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
				<Typography variant="h5" fontWeight="bold">
					Choice of De-identification
				</Typography>
			</Box>

			<Box
				sx={{
					width: 1260,
					height: 92,
					mx: "auto",
					mb: 2,
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					gap: "20px",
				}}
			>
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
					height: 660,
					mx: "auto",
					position: "relative",
				}}
			>
				<Box
					sx={{
						position: "absolute",
						top: 80,
						left: 40,
						width: 820,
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
					onClick={(event) => handleBlockClick("tee", event)}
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
						left="30px"
						px={2}
						py={0.5}
						bgcolor="white"
						borderRadius="12px"
						fontSize="12px"
						fontWeight={700}
						boxShadow={2}
					>
						TEE
					</Box>
					<Box
						position="absolute"
						top="8px"
						right="24px"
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
						<SecurityIcon sx={{ fontSize: 14 }} />
						Trusted Execution
					</Box>
					<Box
						sx={{
							position: "absolute",
							top: 12,
							left: 180,
							display: "flex",
							gap: 1,
						}}
					>
						<Box sx={{ px: 1, py: 0.4, bgcolor: "#e2e8f0", borderRadius: 4, fontSize: "0.66rem", fontWeight: 700 }}>
							Measured Boot
						</Box>
						<Box sx={{ px: 1, py: 0.4, bgcolor: "#dbeafe", borderRadius: 4, fontSize: "0.66rem", fontWeight: 700 }}>
							Remote Attestation
						</Box>
						<Box sx={{ px: 1, py: 0.4, bgcolor: "#dcfce7", borderRadius: 4, fontSize: "0.66rem", fontWeight: 700 }}>
							Sealed Secrets
						</Box>
					</Box>

					<Box
						sx={{
							position: "absolute",
							top: 72,
							left: 32,
							width: 310,
							height: 300,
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
								gap: 1,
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

					<Paper
						elevation={4}
						onClick={(event) => handleBlockClick("aggregation", event)}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 74,
							right: 36,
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
						onClick={(event) => handleBlockClick("sensitivity", event)}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 168,
							right: 36,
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
						onClick={(event) => handleBlockClick("rounding", event)}
						sx={{
							...blockCardSx,
							position: "absolute",
							top: 262,
							right: 36,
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
					onClick={(event) => handleBlockClick("anon_config", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 8,
						left: 255,
						width: 230,
						background: "linear-gradient(135deg, #dbeafe, #eff6ff)",
						...clickableSx("anon_config"),
					}}
				>
					Config
				</Paper>
				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("dp_config", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 8,
						left: 735,
						width: 230,
						background: "linear-gradient(135deg, #ddd6fe, #ede9fe)",
						...clickableSx("dp_config"),
					}}
				>
					Config
				</Paper>

				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("input_blob", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 144,
						right: 30,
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
						top: 284,
						right: 30,
						width: 220,
						background: "linear-gradient(135deg, #ecfdf5, #d1fae5)",
						...clickableSx("key_vault"),
					}}
				>
					Key Vault
				</Paper>

				<Paper
					elevation={4}
					onClick={(event) => handleBlockClick("output_blob", event)}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 424,
						right: 30,
						width: 220,
						background: "linear-gradient(135deg, #eef2ff, #e0e7ff)",
						...clickableSx("output_blob"),
					}}
				>
					Output Blob
				</Paper>

				<svg
					style={{
						position: "absolute",
						inset: 0,
						width: "100%",
						height: "100%",
						pointerEvents: "none",
					}}
					viewBox="0 0 1220 660"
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

					{/* from top choices/buttons to config boxes */}
					<line className="pulse-arrow" x1="370" y1="0" x2="370" y2="8" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="850" y1="0" x2="850" y2="8" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />

					{/* config to TEE internal stages */}
					<line className="pulse-arrow" x1="370" y1="68" x2="230" y2="146" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="850" y1="68" x2="648" y2="148" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />

					{/* DP internal aligned arrows */}
					<line className="pulse-arrow" x1="644" y1="224" x2="644" y2="242" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="644" y1="318" x2="644" y2="336" stroke="#64748b" strokeWidth="2" markerEnd="url(#arrow)" />

					{/* dotted config links to input/key vault */}
					<line className="pulse-arrow" x1="485" y1="38" x2="964" y2="174" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 6" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="485" y1="38" x2="964" y2="324" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 6" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="735" y1="38" x2="964" y2="174" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 6" markerEnd="url(#arrow)" />
					<line className="pulse-arrow" x1="735" y1="38" x2="964" y2="324" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 6" markerEnd="url(#arrow)" />

					{/* normal arrows from input/key vault to TEE */}
					<line className="pulse-arrow" x1="964" y1="174" x2="866" y2="174" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<text x="915" y="162" fill="#334155" fontSize="12" fontWeight="600">data</text>

					<line className="pulse-arrow" x1="964" y1="324" x2="866" y2="324" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
					<text x="915" y="312" fill="#334155" fontSize="12" fontWeight="600">keys</text>

					{/* TEE outbound arrows: anonymisation + DP merge to one output flow */}
					<path
						className="pulse-arrow"
						d="M245 500 C245 530, 520 495, 860 456"
						stroke="#334155"
						strokeWidth="2.8"
						fill="none"
					/>
					<path
						className="pulse-arrow"
						d="M644 398 C644 452, 760 452, 860 456"
						stroke="#334155"
						strokeWidth="2.8"
						fill="none"
					/>
					<path
						className="pulse-arrow"
						d="M860 456 L970 456"
						stroke="#334155"
						strokeWidth="3.2"
						fill="none"
						markerEnd="url(#arrow)"
					/>
					<line className="pulse-arrow" x1="866" y1="324" x2="964" y2="324" stroke="#64748b" strokeWidth="2.2" markerEnd="url(#arrow)" />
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
