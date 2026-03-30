import { useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import {
	Alert,
	Box,
	Button,
	CardHeader,
	Paper,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { setOutputSnapshot } from "@/store/output/outputSlice";

type RunHistoryItem = {
	id: string;
	ranAt: string;
	flow: string;
	status: string;
	outputSnapshot?: unknown;
	formSnapshot?: unknown;
};

const RUN_HISTORY_KEY = "spider.runHistory";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";
const HISTORY_FORM_SNAPSHOT_KEY = "spider.historyFormSnapshot";

const RunHistoryPage = () => {
	const dispatch = useDispatch();
	const [refreshTick, setRefreshTick] = useState(0);

	const historyItems = useMemo(() => {
		try {
			const raw = JSON.parse(localStorage.getItem(RUN_HISTORY_KEY) || "[]");
			if (!Array.isArray(raw)) return [];
			return raw as RunHistoryItem[];
		} catch {
			return [];
		}
	}, [refreshTick]);

	const handleBack = () => {
		sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
		sessionStorage.removeItem(HISTORY_FORM_SNAPSHOT_KEY);
		const previousStep = Number(sessionStorage.getItem("spider.historyPreviousStep"));
		if (Number.isFinite(previousStep) && previousStep >= 1 && previousStep <= 11) {
			dispatch(incrementByAmount(previousStep));
			return;
		}
		dispatch(resets());
	};

	const handleClearHistory = () => {
		localStorage.removeItem(RUN_HISTORY_KEY);
		setRefreshTick((v) => v + 1);
	};

	const handleViewOutput = (entry: RunHistoryItem) => {
		if (!entry.outputSnapshot) return;
		sessionStorage.setItem(HISTORY_OUTPUT_MODE_KEY, "true");
		if (entry.formSnapshot) {
			sessionStorage.setItem(
				HISTORY_FORM_SNAPSHOT_KEY,
				JSON.stringify(entry.formSnapshot),
			);
		} else {
			sessionStorage.removeItem(HISTORY_FORM_SNAPSHOT_KEY);
		}
		dispatch(setOutputSnapshot(entry.outputSnapshot as any));
		dispatch(incrementByAmount(12));
	};

	return (
		<Box sx={{ p: 3 }}>
			<CardHeader
				title="Run History"
			/>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
					<Typography variant="h6">History Entries</Typography>
					<Button
						variant="outlined"
						startIcon={<DeleteSweepIcon />}
						onClick={handleClearHistory}
						disabled={historyItems.length === 0}
					>
						Clear History
					</Button>
				</Box>

				{historyItems.length === 0 ? (
					<Alert severity="info">No run history found yet.</Alert>
				) : (
					<Table size="small">
						<TableHead>
							<TableRow>
								<TableCell>Run Date</TableCell>
								<TableCell>Run Time</TableCell>
								<TableCell>Flow</TableCell>
								<TableCell>Status</TableCell>
								<TableCell align="right">Stored Output</TableCell>
							</TableRow>
						</TableHead>
						<TableBody>
							{historyItems.map((entry) => {
								const runDate = new Date(entry.ranAt);
								return (
									<TableRow key={entry.id}>
										<TableCell>{runDate.toLocaleDateString()}</TableCell>
										<TableCell>{runDate.toLocaleTimeString()}</TableCell>
										<TableCell>{entry.flow}</TableCell>
										<TableCell>{entry.status}</TableCell>
										<TableCell align="right">
											<Button
												size="small"
												variant="outlined"
												disabled={!entry.outputSnapshot}
												onClick={() => handleViewOutput(entry)}
											>
												View Output
											</Button>
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				)}
			</Paper>

			<Box className="buttons">
				<Button variant="contained" startIcon={<ArrowBackIcon />} onClick={handleBack}>
					Back
				</Button>
			</Box>
		</Box>
	);
};

export default RunHistoryPage;
