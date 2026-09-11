import { useState } from "react";
import { Box, Tab, Tabs, Typography } from "@mui/material";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";

export interface DatasetPreviewProps {
	format?: "csv" | "excel" | "json" | "dicom";
	/** Flattened/joined rows (used for CSV, and as the source for the JSON view). */
	rows: any[];
	/** Per-sheet rows for Excel (native sheet structure). */
	sheets?: { name: string; rows: any[] }[];
}

/**
 * Renders a dataset preview in its native shape: Excel as sheet tabs, JSON as
 * formatted JSON, CSV/other as a flat table. Mirrors the output format so the
 * before/after views stay consistent with what the user uploaded.
 */
const DatasetPreview = ({ format, rows, sheets }: DatasetPreviewProps) => {
	const [tab, setTab] = useState(0);

	if (format === "excel" && sheets && sheets.length > 0) {
		const active = sheets[Math.min(tab, sheets.length - 1)];
		return (
			<Box>
				<Tabs
					value={Math.min(tab, sheets.length - 1)}
					onChange={(_e, v) => setTab(v)}
					variant="scrollable"
					scrollButtons="auto"
					sx={{ minHeight: 36, mb: 1, "& .MuiTab-root": { minHeight: 36, textTransform: "none" } }}
				>
					{sheets.map((s) => (
						<Tab key={s.name} label={s.name} />
					))}
				</Tabs>
				{active.rows.length > 0 ? (
					<DataTable dataObject={active.rows} />
				) : (
					<Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
						Sheet "{active.name}" is empty.
					</Typography>
				)}
			</Box>
		);
	}

	if (format === "json") {
		return (
			<Box
				component="pre"
				sx={{
					m: 0,
					p: 2,
					maxHeight: 420,
					overflow: "auto",
					borderRadius: "12px",
					border: "1px solid",
					borderColor: "divider",
					/*
					 * `grey.50` is a fixed #fafafa in both modes, not a themed
					 * surface — and since the text here is inherited (text.primary,
					 * which is near-white in dark mode) that made the JSON preview
					 * white-on-white. `action.hover` is mode-aware and gives the
					 * same slight lift off the card in either theme.
					 */
					bgcolor: "action.hover",
					fontSize: "0.8125rem",
					fontFamily: "monospace",
					whiteSpace: "pre",
				}}
			>
				{JSON.stringify(rows, null, 2)}
			</Box>
		);
	}

	// CSV / DICOM tag row / fallback → flat table
	return <DataTable dataObject={rows} />;
};

export default DatasetPreview;
