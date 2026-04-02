import { Box, Paper, Typography } from "@mui/material";
import SecurityIcon from "@mui/icons-material/Security";
import { anonymisationBlocks } from "./optionPage.constants";
import {
	architectureWrapperSx,
	blockCardSx,
	clickableSx,
} from "./optionPage.styles";

type OptionArchitectureSectionProps = {
	selectedBlock: string;
	onBlockClick: (id: string, event?: { currentTarget: Element }) => void;
};

const OptionArchitectureSection = ({
	selectedBlock,
	onBlockClick,
}: OptionArchitectureSectionProps) => {
	const getClickableSx = (id: string) => clickableSx(selectedBlock, id);

	return (
		<Box sx={architectureWrapperSx}>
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
				onClick={(event) => onBlockClick("left_tee", event)}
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
									onBlockClick(block.id, event);
								}}
								sx={{
									p: 1,
									borderRadius: "10px",
									fontSize: "0.74rem",
									fontWeight: 600,
									textAlign: "center",
									background: "linear-gradient(135deg, #ffffff, #f8fbff)",
									...getClickableSx(block.id),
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
				onClick={(event) => onBlockClick("right_tee", event)}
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
						onBlockClick("aggregation", event);
					}}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 74,
						left: 30,
						width: 360,
						background: "linear-gradient(135deg, #ede9fe, #f5f3ff)",
						...getClickableSx("aggregation"),
					}}
				>
					Aggregation
				</Paper>
				<Paper
					elevation={4}
					onClick={(event) => {
						event.stopPropagation();
						onBlockClick("sensitivity", event);
					}}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 168,
						left: 30,
						width: 360,
						background: "linear-gradient(135deg, #ede9fe, #f5f3ff)",
						...getClickableSx("sensitivity"),
					}}
				>
					Sensitivity Computation + Noise Addition
				</Paper>
				<Paper
					elevation={4}
					onClick={(event) => {
						event.stopPropagation();
						onBlockClick("rounding", event);
					}}
					sx={{
						...blockCardSx,
						position: "absolute",
						top: 262,
						left: 30,
						width: 360,
						background: "linear-gradient(135deg, #ede9fe, #f5f3ff)",
						...getClickableSx("rounding"),
					}}
				>
					Rounding / Clipping
				</Paper>
			</Box>

			<Paper
				elevation={4}
				onClick={(event) => onBlockClick("input_blob", event)}
				sx={{
					...blockCardSx,
					position: "absolute",
					top: 0,
					left: 500,
					width: 220,
					background: "linear-gradient(135deg, #fff7ed, #ffedd5)",
					...getClickableSx("input_blob"),
				}}
			>
				Input Blob
			</Paper>
			<Paper
				elevation={4}
				onClick={(event) => onBlockClick("key_vault", event)}
				sx={{
					...blockCardSx,
					position: "absolute",
					top: 80,
					left: 500,
					width: 220,
					background: "linear-gradient(135deg, #ecfdf5, #d1fae5)",
					...getClickableSx("key_vault"),
				}}
			>
				Input Key Vault
			</Paper>

			<Paper
				elevation={4}
				onClick={(event) => onBlockClick("output_blob", event)}
				sx={{
					...blockCardSx,
					position: "absolute",
					top: 600,
					left: 500,
					width: 220,
					background: "linear-gradient(135deg, #eef2ff, #e0e7ff)",
					...getClickableSx("output_blob"),
				}}
			>
				Output Blob
			</Paper>
			<Paper
				elevation={4}
				onClick={(event) => onBlockClick("output_key_vault", event)}
				sx={{
					...blockCardSx,
					position: "absolute",
					top: 670,
					left: 500,
					width: 220,
					background: "linear-gradient(135deg, #ecfdf5, #bbf7d0)",
					...getClickableSx("output_key_vault"),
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

				<line
					className="arrow"
					x1="390"
					y1="-39"
					x2="390"
					y2="140"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
				<line
					className="arrow"
					x1="870"
					y1="-39"
					x2="870"
					y2="140"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>

				<line
					className="arrow"
					x1="870"
					y1="286"
					x2="870"
					y2="318"
					stroke="#64748b"
					strokeWidth="2"
					markerEnd="url(#arrow)"
				/>
				<line
					className="arrow"
					x1="870"
					y1="380"
					x2="870"
					y2="412"
					stroke="#64748b"
					strokeWidth="2"
					markerEnd="url(#arrow)"
				/>

				<polyline
					className="arrow"
					points="500,30 390,30 390,140"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
				<polyline
					className="arrow"
					points="720,30 870,30 870,140"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>

				<polyline
					className="arrow"
					points="500,110 390,110 390,140"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
				<polyline
					className="arrow"
					points="720,110 870,110 870,140"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>

				<polyline
					className="arrow"
					points="390,570 390,630 490,630"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
				<polyline
					className="arrow"
					points="870,570 870,630 730,630"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>

				<polyline
					className="arrow"
					points="390,570 390,710 490,710"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
				<polyline
					className="arrow"
					points="870,570 870,710 730,710"
					fill="none"
					stroke="#64748b"
					strokeWidth="2.2"
					markerEnd="url(#arrow)"
				/>
			</svg>
		</Box>
	);
};

export default OptionArchitectureSection;

