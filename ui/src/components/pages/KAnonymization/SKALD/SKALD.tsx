import { Box, Typography, Alert, Button, Card, CardActionArea, CardContent } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import BoltIcon from "@mui/icons-material/Bolt";
import ManageSearchIcon from "@mui/icons-material/ManageSearch";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import QuasiIdentifierSelector from "./QuasiIdentifierSelector";
import ChunkingParameters from "./ChunkingParameters";
import SKALDAnonymizationParameters from "./SKALDAnonymizationParameters";
import ParameterGrid from "./ParameterGrid";
import { useContext, useEffect, useState } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "@/store/store";
import {
	getSkaldPassMode,
	getSkaldPass1Result,
	getSkaldSelectedCell,
	setPassMode,
	setSelectedCell,
	setPass1Result,
} from "@/store/skaldPass/skaldPassSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import { decodeJwtPayload } from "@/utils/authStorage";
import { getInputBlobUrl } from "@/store/blobUrls/blobUrlsSlice";
import { PassMode, Pass1Response } from "@/types/skaldPassTypes";
import "./SKALD.scss";

const PASS1_RESULTS_KEY = "spider.pass1Results";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

interface PendingPass2Entry {
	userId: string;
	datasetId: string;
	blobUrl: string;
	savedAt: string;
	pass1Result: Pass1Response;
}

const getUserKey = (token: string | null): string => {
	if (!token) return "anonymous";
	const payload = decodeJwtPayload(token);
	return payload?.sub || payload?.email || token.slice(0, 24);
};

const loadMatchingPending = (userId: string, datasetId: string): PendingPass2Entry | null => {
	try {
		const raw = localStorage.getItem(PASS1_RESULTS_KEY);
		const all: PendingPass2Entry[] = raw ? JSON.parse(raw) : [];
		const cutoff = Date.now() - THIRTY_DAYS_MS;
		return (
			all.find(
				(e) =>
					e.userId === userId &&
					e.datasetId === datasetId &&
					new Date(e.savedAt).getTime() > cutoff,
			) ?? null
		);
	} catch {
		return null;
	}
};

const removePending = (userId: string, datasetId: string) => {
	try {
		const raw = localStorage.getItem(PASS1_RESULTS_KEY);
		const all: PendingPass2Entry[] = raw ? JSON.parse(raw) : [];
		const updated = all.filter(
			(e) => !(e.userId === userId && e.datasetId === datasetId),
		);
		localStorage.setItem(PASS1_RESULTS_KEY, JSON.stringify(updated));
	} catch {}
};

/**
 * The two run modes, named for the decision the user is actually making.
 *
 * "No Bounds" and "Two-Pass" described the algorithm, which is the wrong
 * question to put to someone who has never chosen a k before: both labels are
 * equally opaque unless you already know what a parameter-grid search is, and
 * the mode that helps you read as the more advanced of the two. The mode ids
 * (`no_bounds` / `two_pass`) are unchanged — they are part of the enclave
 * contract and travel to the pipeline as `pass`.
 */
const MODE_CONFIG = {
	no_bounds: {
		icon: BoltIcon,
		// Phrased as what each mode does, not as what it implies about the
		// reader. "I need help" told a user choosing the recommended option
		// that they were the one who needed it.
		label: "Use my own parameters",
		sub: "Runs in one pass with the k and suppression limit you set below",
		selectedBg: "#eef2ff",
		selectedBorder: "#5b6ef5",
		selectedIcon: "#4f46e5",
		selectedText: "#312e81",
		// One of the two modes is always selected, so without a dark pair there
		// is always a white card here. Indigo at low alpha over the panel reads
		// as the same "this one is chosen" tint the light card gives.
		selectedBgDark: "rgba(99, 102, 241, 0.16)",
		selectedIconDark: "#a5b4fc",
		selectedTextDark: "#c7d2fe",
	},
	two_pass: {
		icon: ManageSearchIcon,
		label: "Suggest parameters for me",
		sub: "Searches the parameter grid first and suggests a k-optimal setting, then generalises with it",
		selectedBg: "#eff6ff",
		selectedBorder: "#3b82f6",
		selectedIcon: "#1d4ed8",
		selectedText: "#1e3a8a",
		selectedBgDark: "rgba(59, 130, 246, 0.16)",
		selectedIconDark: "#93c5fd",
		selectedTextDark: "#bfdbfe",
	},
} as const;

const SKALD = () => {
	const dispatch = useDispatch<AppDispatch>();
	const muiTheme = useTheme();
	const isDark = muiTheme.palette.mode === "dark";
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const passMode = useSelector(getSkaldPassMode);
	const pass1Result = useSelector(getSkaldPass1Result);
	const selectedCell = useSelector(getSkaldSelectedCell);
	const accessToken = useSelector(selectAccessToken);
	const inputBlobUrl = useSelector(getInputBlobUrl);

	const dataType = values?.data_type;
	const [pending, setPending] = useState<PendingPass2Entry | null>(null);

	const userId = getUserKey(accessToken);
	const datasetId = inputBlobUrl || values?.fetch_url || "";

	useEffect(() => {
		if (!datasetId) return;
		setPending(loadMatchingPending(userId, datasetId));
	}, [userId, datasetId]);

	// When returning from output page with a pass 1 result, auto-fill k_optimal
	useEffect(() => {
		if (!pass1Result || !dataType) return;
		const currentK = values?.[dataType]?.k_anonymize?.k;
		if (currentK !== pass1Result.k_optimal) {
			form.change(`${dataType}.k_anonymize.k`, pass1Result.k_optimal);
			form.change(`${dataType}.suppression_limit`, pass1Result.suppression_limit);
			form.change(`${dataType}.pass`, "pass2");
		}
		dispatch(setSelectedCell({ k: pass1Result.k_optimal, suppression_limit: pass1Result.suppression_limit }));
	}, [pass1Result]);

	/**
	 * Write the selected mode into the form, including the default one.
	 *
	 * The mode's default lives in redux but `pass` is what both the pipeline and
	 * getRunBlockers read, and it was only ever written by a click on the mode
	 * cards. So a user who accepted the default two-pass mode got the worst of
	 * both: the k and suppression-limit inputs hidden (pass 1 is what chooses
	 * them) while the Run button still refused to proceed without them.
	 *
	 * Only fills an absent value — a restored session or a pass-1 result may
	 * already have put "pass2" here, and that must win.
	 */
	useEffect(() => {
		if (!dataType || values?.[dataType]?.pass) return;
		form.change(`${dataType}.pass`, passMode === "two_pass" ? "pass1" : "no_bounds");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [dataType, passMode]);

	const handlePassModeChange = (newMode: PassMode) => {
		dispatch(setPassMode(newMode));
		form.change(
			`${dataType}.pass`,
			newMode === "two_pass" ? "pass1" : "no_bounds",
		);
	};

	const handleCellClick = (k: number, suppressionLimit: number) => {
		dispatch(setSelectedCell({ k, suppression_limit: suppressionLimit }));
		form.change(`${dataType}.k_anonymize.k`, k);
		form.change(`${dataType}.suppression_limit`, suppressionLimit);
		form.change(`${dataType}.pass`, "pass2");
	};

	const handleResume = () => {
		if (!pending) return;
		dispatch(setPass1Result(pending.pass1Result));
		dispatch(setPassMode("two_pass"));
		form.change(`${dataType}.pass`, "pass2");
		removePending(userId, datasetId);
		setPending(null);
	};

	const handleDismissResume = () => {
		removePending(userId, datasetId);
		setPending(null);
	};

	return (
		<>
			<div className="formComponent">
				<Typography variant="h5">K-Anonymized Release (SKALD)</Typography>

				{/* Resume banner */}
				{pending && !pass1Result && (
					<Alert
						severity="warning"
						sx={{ mt: 2, mb: 1 }}
						action={
							<Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
								<Button size="small" variant="contained" color="warning" onClick={handleResume}>
									Resume
								</Button>
								<Button size="small" color="inherit" onClick={handleDismissResume}>
									Dismiss
								</Button>
							</Box>
						}
					>
						<strong>Saved Pass 2 found</strong> — saved{" "}
						{new Date(pending.savedAt).toLocaleString()}.
						{pending.blobUrl && (
							<>
								{" "}Dataset:{" "}
								<strong title={pending.blobUrl}>
									{pending.blobUrl.length > 60
										? `…${pending.blobUrl.slice(-55)}`
										: pending.blobUrl}
								</strong>.
							</>
						)}
						{" "}k&#8209;optimal was <strong>{pending.pass1Result.k_optimal}</strong>.
					</Alert>
				)}

				{/* Run mode selector */}
				<Box sx={{ mt: 2, mb: 1 }}>
					<Typography
						variant="caption"
						sx={{ color: "text.secondary", display: "block", mb: 1, fontWeight: 600, letterSpacing: 0.3 }}
					>
						How do you want to set the privacy parameters?
					</Typography>
					<Box sx={{ display: "flex", gap: 2 }}>
						{(["no_bounds", "two_pass"] as PassMode[]).map((mode) => {
							const cfg = MODE_CONFIG[mode];
							const Icon = cfg.icon;
							const selected = passMode === mode;
							return (
								<Card
									key={mode}
									variant="outlined"
									sx={{
										flex: 1,
										border: selected
											? `2px solid ${cfg.selectedBorder}`
											: isDark ? "2px solid rgba(28,42,62,0.8)" : "2px solid #e2e8f0",
										borderRadius: 2,
										backgroundColor: selected
											? isDark ? cfg.selectedBgDark : cfg.selectedBg
											: isDark ? "rgba(18,25,38,0.7)" : "#fff",
										transition: "border-color 0.18s, background-color 0.18s, box-shadow 0.18s",
										boxShadow: selected ? "0 2px 12px rgba(79,70,229,0.10)" : "none",
										"&:hover": { borderColor: cfg.selectedBorder, boxShadow: "0 2px 8px rgba(79,70,229,0.08)" },
									}}
								>
									<CardActionArea onClick={() => handlePassModeChange(mode)} sx={{ p: 0 }}>
										<CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
											<Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, mb: 0.5 }}>
												<Icon
													sx={{
														fontSize: 22,
														flexShrink: 0,
														color: selected
															? isDark ? cfg.selectedIconDark : cfg.selectedIcon
															: isDark ? "#64748b" : "#94a3b8",
														transition: "color 0.18s",
													}}
												/>
												<Typography
													variant="subtitle2"
													sx={{
														fontWeight: 700,
														color: selected
															? isDark ? cfg.selectedTextDark : cfg.selectedText
															: "text.primary",
														fontSize: "0.875rem",
														lineHeight: 1.35,
													}}
												>
													{cfg.label}
												</Typography>
												{selected && (
													<CheckCircleIcon
														sx={{
															fontSize: 16,
															flexShrink: 0,
															color: isDark ? cfg.selectedIconDark : cfg.selectedIcon,
															ml: "auto",
															mt: 0.25,
														}}
													/>
												)}
											</Box>
											<Typography
												variant="caption"
												sx={{
													color: selected
														? isDark ? cfg.selectedTextDark : cfg.selectedText
														: "text.secondary",
													opacity: selected ? 0.8 : 1,
													lineHeight: 1.4,
												}}
											>
												{cfg.sub}
											</Typography>
										</CardContent>
									</CardActionArea>
								</Card>
							);
						})}
					</Box>
				</Box>

				{passMode === "two_pass" && !pass1Result && (
					<Alert severity="info" sx={{ mb: 1, py: 0.5 }}>
						Configure your parameters below, then click{" "}
						<strong>Run the Application</strong> in the Summary step.
						Pass 1 will search the parameter grid and return k&#8209;optimal.
						You can then adjust k and re-run for Pass 2.
					</Alert>
				)}

				<Box
					sx={{
						mt: 1,
						p: 2,
						border: isDark ? "2px solid rgba(45,212,167,0.35)" : "2px solid #90caf9",
						borderRadius: 2,
						backgroundColor: isDark ? "rgba(14,20,32,0.55)" : "#f3f8ff",
					}}
				>
					<Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
						K-anonymity Parameters
					</Typography>
					<QuasiIdentifierSelector />
					<ChunkingParameters />
					{(passMode === "no_bounds" || pass1Result) && (
						<>
							<br />
							<SKALDAnonymizationParameters />
						</>
					)}
				</Box>

				{/* Pass 1 results grid — shown after returning from output page */}
				{pass1Result && (
					<>
						<ParameterGrid
							pass1Result={pass1Result}
							selectedCell={selectedCell}
							onCellClick={handleCellClick}
						/>
						<Alert severity="success" sx={{ mt: 2 }}>
							Pass 1 complete — k set to{" "}
							<strong>{values?.[dataType]?.k_anonymize?.k}</strong> with
							suppression limit{" "}
							<strong>{values?.[dataType]?.suppression_limit}</strong>. Click
							a cell above to adjust, then run the Application again for
							Pass 2.
						</Alert>
					</>
				)}
			</div>
		</>
	);
};

export default SKALD;
