import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import ParameterGrid from "@/components/pages/KAnonymization/SKALD/ParameterGrid";
import type { Pass1Response } from "@/types/skaldPassTypes";
import type { AoClient } from "../ao/aoClient";
import { choiceId, fetchExploreGrid } from "./exploreGrid";

interface Props {
	ao: Pick<AoClient, "download" | "approve">;
	jobId: string;
	summaryKey: CryptoKey;
	onApproved: () => void;
}

/** Shown while a job is AWAITING_APPROVAL: pick a cell, then POST /approve. */
const ExploreKGrid = ({ ao, jobId, summaryKey, onApproved }: Props) => {
	const [grid, setGrid] = useState<Pass1Response | null>(null);
	const [sel, setSel] = useState<{ k: number; suppression_limit: number } | null>(null);
	const [err, setErr] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let live = true;
		(async () => {
			try {
				const { download_url } = await ao.download(jobId);
				const g = await fetchExploreGrid({ downloadUrl: download_url, jobId, summaryKey });
				if (!live) return;
				setGrid(g);
				setSel({ k: g.k_optimal, suppression_limit: g.suppression_limit });
			} catch (e) {
				if (live) setErr(e instanceof Error ? e.message : String(e));
			}
		})();
		return () => { live = false; };
	}, [ao, jobId, summaryKey]);

	if (err) return <Alert severity="error">{err}</Alert>;
	if (!grid) return <CircularProgress size={24} aria-label="Loading the parameter grid" />;

	const approve = async () => {
		const cell = grid.parameter_grid.find((c) => c.k === sel?.k && Math.abs(c.suppression_limit - (sel?.suppression_limit ?? -1)) < 1e-4);
		if (!cell) return;
		setBusy(true);
		try {
			await ao.approve(jobId, choiceId(cell));
			onApproved();
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
			setBusy(false);
		}
	};

	return (
		<Box>
			<Typography variant="h6" gutterBottom>Choose k</Typography>
			<Typography variant="body2" sx={{ mb: 1 }}>
				This grid was decrypted in your browser; the orchestrator never sees it. Pick a cell to start the anonymisation.
			</Typography>
			<ParameterGrid pass1Result={grid} selectedCell={sel} onCellClick={(k, suppression_limit) => setSel({ k, suppression_limit })} />
			<Button variant="contained" sx={{ mt: 2 }} disabled={busy || !sel} onClick={approve}>Approve and run</Button>
		</Box>
	);
};

export default ExploreKGrid;
