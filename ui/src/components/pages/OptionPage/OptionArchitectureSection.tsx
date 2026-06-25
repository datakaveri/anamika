import { Box, Paper, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import SecurityIcon from "@mui/icons-material/Security";
import { anonymisationBlocks } from "./optionPage.constants";
import {
	architectureWrapperSx,
	blockCardSx,
	darkBlockCardOverrideSx,
	clickableSx,
	darkClickableSx,
} from "./optionPage.styles";

type OptionArchitectureSectionProps = {
	selectedBlock: string;
	onBlockClick: (id: string, event?: { currentTarget: Element }) => void;
};

const OptionArchitectureSection = ({
	selectedBlock,
	onBlockClick,
}: OptionArchitectureSectionProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const getClickableSx = (id: string) =>
		isDark ? darkClickableSx(selectedBlock, id) : clickableSx(selectedBlock, id);

	const blobPaperSx = (lightBg: string, darkAccentRgb: string) => ({
		...blockCardSx,
		...(isDark ? darkBlockCardOverrideSx : {}),
		background: isDark ? `rgba(${darkAccentRgb}, 0.08)` : lightBg,
		border: isDark ? `1px solid rgba(${darkAccentRgb}, 0.28)` : "none",
		boxShadow: isDark ? `0 0 16px rgba(${darkAccentRgb}, 0.12)` : undefined,
	});

	return (
		<Box sx={architectureWrapperSx}>
			{/* ── Left TEE (Anonymisation) ── */}
			<Box
				sx={{
					position: "absolute",
					top: 150,
					left: 180,
					width: 420,
					height: 420,
					border: isDark ? "2px solid rgba(255,122,89,0.45)" : "2px solid #6b97d8",
					borderRadius: "20px",
					background: isDark
						? "radial-gradient(circle at 25% 20%, rgba(255,122,89,0.07), transparent 45%)"
						: "radial-gradient(circle at 25% 20%, rgba(125,211,252,0.24), transparent 45%), linear-gradient(145deg, #f8fafc, #eef2f7)",
					backgroundImage: isDark
						? `linear-gradient(to right, rgba(28,42,62,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(28,42,62,0.5) 1px, transparent 1px)`
						: `linear-gradient(to right, #e8edf3 1px, transparent 1px), linear-gradient(to bottom, #e8edf3 1px, transparent 1px)`,
					backgroundSize: "40px 40px",
					p: 3,
					boxShadow: isDark
						? "0 0 0 1px rgba(255,122,89,0.2), 0 16px 42px rgba(0,0,0,0.45), 0 0 32px rgba(255,122,89,0.08)"
						: "0 0 0 1px rgba(125,211,252,0.35), 0 16px 42px rgba(15,23,42,0.16)",
					overflow: "visible",
					cursor: "pointer",
				}}
				onClick={(event) => onBlockClick("left_tee", event)}
			>
				<Box
					sx={{
						position: "absolute",
						inset: 10,
						border: isDark
							? "1px dashed rgba(255,122,89,0.28)"
							: "1px dashed rgba(37,99,235,0.45)",
						borderRadius: "14px",
						boxShadow: isDark
							? "inset 0 0 16px rgba(255,122,89,0.05)"
							: "inset 0 0 16px rgba(37,99,235,0.10), inset 0 0 0 1px rgba(255,255,255,0.45)",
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

				{/* Anonymisation techniques inner box */}
				<Box
					sx={{
						position: "absolute",
						top: 72,
						left: 32,
						width: 350,
						height: 250,
						border: isDark ? "1px solid rgba(45,212,167,0.28)" : "1px solid #93c5fd",
						borderRadius: "12px",
						p: 3,
						background: isDark
							? "rgba(45,212,167,0.04)"
							: "linear-gradient(135deg, #e0f2fe, #f0f9ff)",
						boxShadow: isDark
							? "0 0 20px rgba(45,212,167,0.08)"
							: "0 6px 20px rgba(59,130,246,0.10)",
					}}
				>
					<Typography
						variant="subtitle1"
						fontWeight="bold"
						mb={2}
						sx={{ color: isDark ? "#dde6f0" : "inherit" }}
					>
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
								elevation={isDark ? 0 : 2}
								onClick={(event) => {
									event.stopPropagation();
									onBlockClick(block.id, event);
								}}
								sx={{
									p: 1,
									borderRadius: "10px",
									fontSize: "0.74rem",
									fontWeight: 600,
									textAlign: "center",
									color: isDark ? "#dde6f0" : "inherit",
									background: isDark
										? "rgba(45,212,167,0.07)"
										: "linear-gradient(135deg, #ffffff, #f8fbff)",
									border: isDark ? "1px solid rgba(45,212,167,0.2)" : "none",
									transition: "all 0.2s ease",
									"&:hover": isDark ? { boxShadow: "0 0 12px rgba(45,212,167,0.2)" } : {},
									...getClickableSx(block.id),
								}}
							>
								{block.label}
							</Paper>
						))}
					</Box>
				</Box>
			</Box>

			{/* ── Right TEE (Differential Privacy) ── */}
			<Box
				sx={{
					position: "absolute",
					top: 150,
					left: 660,
					width: 420,
					height: 420,
					border: isDark ? "2px solid rgba(157,140,255,0.45)" : "2px solid #6b97d8",
					borderRadius: "20px",
					background: isDark
						? "radial-gradient(circle at 75% 20%, rgba(157,140,255,0.07), transparent 45%)"
						: "radial-gradient(circle at 75% 20%, rgba(196,181,253,0.24), transparent 45%), linear-gradient(145deg, #f8fafc, #eef2f7)",
					backgroundImage: isDark
						? `linear-gradient(to right, rgba(28,42,62,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(28,42,62,0.5) 1px, transparent 1px)`
						: `linear-gradient(to right, #e8edf3 1px, transparent 1px), linear-gradient(to bottom, #e8edf3 1px, transparent 1px)`,
					backgroundSize: "40px 40px",
					p: 3,
					boxShadow: isDark
						? "0 0 0 1px rgba(157,140,255,0.2), 0 16px 42px rgba(0,0,0,0.45), 0 0 32px rgba(157,140,255,0.08)"
						: "0 0 0 1px rgba(125,211,252,0.35), 0 16px 42px rgba(15,23,42,0.16)",
					overflow: "visible",
					cursor: "pointer",
				}}
				onClick={(event) => onBlockClick("right_tee", event)}
			>
				<Box
					sx={{
						position: "absolute",
						inset: 10,
						border: isDark
							? "1px dashed rgba(157,140,255,0.28)"
							: "1px dashed rgba(124,58,237,0.45)",
						borderRadius: "14px",
						boxShadow: isDark
							? "inset 0 0 16px rgba(157,140,255,0.05)"
							: "inset 0 0 16px rgba(124,58,237,0.10), inset 0 0 0 1px rgba(255,255,255,0.45)",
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

				{(["aggregation", "sensitivity", "rounding"] as const).map((id, i) => {
					const labels: Record<string, string> = {
						aggregation: "Aggregation",
						sensitivity: "Sensitivity Computation + Noise Addition",
						rounding: "Rounding / Clipping",
					};
					const tops = [74, 168, 262];
					return (
						<Paper
							key={id}
							elevation={isDark ? 0 : 4}
							onClick={(event) => {
								event.stopPropagation();
								onBlockClick(id, event);
							}}
							sx={{
								...blockCardSx,
								...(isDark ? darkBlockCardOverrideSx : {}),
								position: "absolute",
								top: tops[i],
								left: 30,
								width: 360,
								background: isDark
									? "rgba(157,140,255,0.07)"
									: "linear-gradient(135deg, #ede9fe, #f5f3ff)",
								border: isDark ? "1px solid rgba(157,140,255,0.22)" : "none",
								...getClickableSx(id),
							}}
						>
							{labels[id]}
						</Paper>
					);
				})}
			</Box>

			{/* ── Blob Papers ── */}
			<Paper
				elevation={isDark ? 0 : 4}
				onClick={(event) => onBlockClick("input_blob", event)}
				sx={{
					...blobPaperSx("linear-gradient(135deg, #fff7ed, #ffedd5)", "242,169,59"),
					position: "absolute",
					top: 0,
					left: 500,
					width: 220,
					...getClickableSx("input_blob"),
				}}
			>
				Input Blob
			</Paper>
			<Paper
				elevation={isDark ? 0 : 4}
				onClick={(event) => onBlockClick("key_vault", event)}
				sx={{
					...blobPaperSx("linear-gradient(135deg, #ecfdf5, #d1fae5)", "45,212,167"),
					position: "absolute",
					top: 80,
					left: 500,
					width: 220,
					...getClickableSx("key_vault"),
				}}
			>
				Input Key Vault
			</Paper>
			<Paper
				elevation={isDark ? 0 : 4}
				onClick={(event) => onBlockClick("output_blob", event)}
				sx={{
					...blobPaperSx("linear-gradient(135deg, #eef2ff, #e0e7ff)", "99,102,241"),
					position: "absolute",
					top: 600,
					left: 500,
					width: 220,
					...getClickableSx("output_blob"),
				}}
			>
				Output Blob
			</Paper>
			<Paper
				elevation={isDark ? 0 : 4}
				onClick={(event) => onBlockClick("output_key_vault", event)}
				sx={{
					...blobPaperSx("linear-gradient(135deg, #ecfdf5, #bbf7d0)", "45,212,167"),
					position: "absolute",
					top: 670,
					left: 500,
					width: 220,
					...getClickableSx("output_key_vault"),
				}}
			>
				Output Key Vault
			</Paper>

			{/* ── SVG Arrows ── */}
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
						<path d="M0,0 L0,6 L9,3 z" fill={isDark ? "#4a5e72" : "#64748b"} />
					</marker>
					<linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" stopColor={isDark ? "#2dd4a7" : "#475569"} />
						<stop offset="100%" stopColor={isDark ? "#f2a93b" : "#0f172a"} />
					</linearGradient>
				</defs>

				{[
					{ x1: 390, y1: -39, x2: 390, y2: 140 },
					{ x1: 870, y1: -39, x2: 870, y2: 140 },
					{ x1: 870, y1: 286, x2: 870, y2: 318 },
					{ x1: 870, y1: 380, x2: 870, y2: 412 },
				].map((ln, i) => (
					<line
						key={i}
						className="arrow"
						{...ln}
						stroke={isDark ? "#2a3f55" : "#64748b"}
						strokeWidth={i < 2 ? 2.2 : 2}
						markerEnd="url(#arrow)"
					/>
				))}

				{[
					{ points: "500,30 390,30 390,140" },
					{ points: "720,30 870,30 870,140" },
					{ points: "500,110 390,110 390,140" },
					{ points: "720,110 870,110 870,140" },
					{ points: "390,570 390,630 490,630" },
					{ points: "870,570 870,630 730,630" },
					{ points: "390,570 390,710 490,710" },
					{ points: "870,570 870,710 730,710" },
				].map((pl, i) => (
					<polyline
						key={i}
						className="arrow"
						{...pl}
						fill="none"
						stroke={isDark ? "#2a3f55" : "#64748b"}
						strokeWidth="2.2"
						markerEnd="url(#arrow)"
					/>
				))}
			</svg>
		</Box>
	);
};

export default OptionArchitectureSection;
