import { useState } from "react";
import { Box, Chip, Collapse, IconButton, Link, Typography } from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { SampleDataset, SAMPLE_DATASETS } from "@/types/privacyAssistantTypes";

const DOMAIN_COLOR: Record<string, "primary" | "success" | "warning" | "info" | "secondary"> = {
	Healthcare: "primary",
	Telangana: "success",
	Banking: "warning",
	Research: "info",
	Ecommerce: "secondary",
};

interface SampleDatasetPickerProps {
	selectedId: string | null;
	onSelect: (sample: SampleDataset) => void;
	onClear: () => void;
	disabled?: boolean;
}

const SampleDatasetPicker = ({ selectedId, onSelect, onClear, disabled }: SampleDatasetPickerProps) => {
	const [collapsed, setCollapsed] = useState(false);

	return (
		<Box className="pa-sample-picker">
			<Box
				className="pa-sample-picker-header"
				onClick={() => setCollapsed((v) => !v)}
			>
				<Typography variant="subtitle2" fontWeight={600}>
					Try a sample dataset
				</Typography>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
					{selectedId && (
						<Link
							component="button"
							variant="caption"
							onClick={(e) => {
								e.stopPropagation();
								onClear();
							}}
							sx={{ color: "text.secondary" }}
						>
							Clear sample
						</Link>
					)}
					<IconButton
						size="small"
						onClick={(e) => {
							e.stopPropagation();
							setCollapsed((v) => !v);
						}}
					>
						{collapsed ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
					</IconButton>
				</Box>
			</Box>

			<Collapse in={!collapsed}>
				<Box className="pa-sample-grid">
					{SAMPLE_DATASETS.map((sample) => {
						const unavailable = !sample.url;
						const selected = selectedId === sample.id;
						const clickable = !unavailable && !disabled;
						return (
							<Box
								key={sample.id}
								className={[
									"pa-sample-card",
									selected ? "pa-sample-card--selected" : "",
									unavailable ? "pa-sample-card--disabled" : "",
									disabled && !selected ? "pa-sample-card--muted" : "",
								]
									.filter(Boolean)
									.join(" ")}
								onClick={() => clickable && onSelect(sample)}
							>
								<Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", mb: 0.5 }}>
									<Typography variant="subtitle2" fontWeight={600} sx={{ lineHeight: 1.3, fontSize: "0.82rem" }}>
										{sample.name}
									</Typography>
									{unavailable && (
										<Chip
											label="Coming soon"
											size="small"
											variant="outlined"
											sx={{ fontSize: "0.62rem", height: 16, ml: 0.5, flexShrink: 0 }}
										/>
									)}
								</Box>
								<Chip
									label={sample.domain}
									size="small"
									color={DOMAIN_COLOR[sample.domain] ?? "default"}
									sx={{ mb: 0.75, height: 18, fontSize: "0.68rem" }}
								/>
								<Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.35 }}>
									{sample.scenario}
								</Typography>
							</Box>
						);
					})}
				</Box>
			</Collapse>
		</Box>
	);
};

export default SampleDatasetPicker;
