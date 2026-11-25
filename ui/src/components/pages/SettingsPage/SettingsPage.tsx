import { FormEvent, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
	Alert,
	Box,
	Button,
	CardHeader,
	Chip,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	Paper,
	Switch,
	TextField,
	Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import RestoreIcon from "@mui/icons-material/Restore";
import DocumentScannerIcon from "@mui/icons-material/DocumentScanner";
import { checkDevPassword, devModeAvailable, getOcrKey, setDevMode, setOcrKey, useDevMode } from "@/utils/devMode";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { clearOutput } from "@/store/output/outputSlice";
import { RootState } from "@/store/store";

const SettingsPage = () => {
	const dispatch = useDispatch();
	const accessToken = useSelector((state: RootState) => state.auth.accessToken);
	const [mode, setMode] = useState<"light" | "dark">(
		localStorage.getItem("ui-theme-mode") === "dark" ? "dark" : "light",
	);

	const userDisplayName = useMemo(() => {
		if (!accessToken) return "User";
		try {
			const payloadBase64 = accessToken.split(".")[1] || "";
			const normalized = payloadBase64.replace(/-/g, "+").replace(/_/g, "/");
			const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
			const payload = JSON.parse(atob(padded));
			return (
				payload?.name ||
				payload?.preferred_username ||
				payload?.email ||
				payload?.sub ||
				"User"
			);
		} catch {
			return "User";
		}
	}, [accessToken]);

	const navigate = useNavigate();
	const devMode = useDevMode();
	const [pwOpen, setPwOpen] = useState(false);
	const [pw, setPw] = useState("");
	const [pwError, setPwError] = useState(false);
	const [ocrKey, setOcrKeyInput] = useState(getOcrKey);
	const [keySaved, setKeySaved] = useState(false);

	const closePw = () => {
		setPwOpen(false);
		setPw("");
		setPwError(false);
	};

	const submitPw = async (event: FormEvent) => {
		event.preventDefault();
		if (await checkDevPassword(pw)) {
			setDevMode(true);
			closePw();
		} else {
			setPwError(true);
		}
	};

	const applyTheme = (nextMode: "light" | "dark") => {
		setMode(nextMode);
		window.dispatchEvent(
			new CustomEvent("set-theme-mode", {
				detail: nextMode,
			}),
		);
	};

	const handleBack = () => {
		const previousStep = Number(sessionStorage.getItem("spider.settingsPreviousStep"));
		if (Number.isFinite(previousStep) && previousStep >= 1 && previousStep <= 9) {
			dispatch(incrementByAmount(previousStep));
			return;
		}
		dispatch(resets());
	};

	const handleResetEverything = () => {
		dispatch(clearOutput());
		sessionStorage.removeItem("spider.outputContainerUrl");
		dispatch(resets());
		window.location.href = `${window.location.origin}/`;
	};

	return (
		<Box sx={{ p: 3 }}>
			<CardHeader
				title="Settings"

			/>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Typography variant="h6" gutterBottom>
					Theme
				</Typography>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
					<Typography variant="body2">Light</Typography>
					<Switch
						checked={mode === "dark"}
						onChange={(event) =>
							applyTheme(event.target.checked ? "dark" : "light")
						}
					/>
					<Typography variant="body2">Dark</Typography>
					<Chip
						size="small"
						label={`Current: ${mode}`}
						color={mode === "dark" ? "secondary" : "primary"}
					/>
				</Box>
			</Paper>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Typography variant="h6" gutterBottom>
					Account
				</Typography>
				<TextField
					label="Username"
					value={userDisplayName}
					fullWidth
					disabled
					helperText="Locked for now"
				/>
			</Paper>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Typography variant="h6" gutterBottom>
					Developer mode
				</Typography>
				<Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
					Shows tools that are not part of Anamika yet, such as Document OCR. Needs the developer password.
				</Typography>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
					<Typography variant="body2">Off</Typography>
					<Switch
						checked={devMode}
						disabled={!devModeAvailable()}
						onChange={(event) => (event.target.checked ? setPwOpen(true) : setDevMode(false))}
						inputProps={{ "aria-label": "Developer mode" }}
					/>
					<Typography variant="body2">On</Typography>
					{devMode && (
						<Button
							variant="outlined"
							size="small"
							startIcon={<DocumentScannerIcon />}
							onClick={() => navigate("/dev/ocr")}
						>
							Open Document OCR
						</Button>
					)}
				</Box>
				{devMode && (
					<Box sx={{ display: "flex", gap: 1, mt: 2, alignItems: "flex-start", flexWrap: "wrap" }}>
						<TextField
							size="small"
							type="password"
							label="OCR access key"
							autoComplete="off"
							value={ocrKey}
							onChange={(e) => {
								setOcrKeyInput(e.target.value);
								setKeySaved(false);
							}}
							helperText={
								keySaved
									? "Saved in this browser"
									: "Needed for Document OCR on the deployed site. Kept in this browser only."
							}
							sx={{ minWidth: 340 }}
						/>
						<Button
							variant="outlined"
							onClick={() => {
								setOcrKey(ocrKey);
								setKeySaved(true);
							}}
						>
							Save key
						</Button>
					</Box>
				)}
				{!devModeAvailable() && (
					<Alert severity="info" sx={{ mt: 1.5 }}>
						Not configured for this build (VITE_DEV_MODE_PASSWORD_SHA256 is not set).
					</Alert>
				)}
			</Paper>

			<Dialog open={pwOpen} onClose={closePw} maxWidth="xs" fullWidth>
				<form onSubmit={submitPw}>
					<DialogTitle>Turn on developer mode</DialogTitle>
					<DialogContent>
						<TextField
							autoFocus
							fullWidth
							margin="dense"
							type="password"
							label="Developer password"
							autoComplete="off"
							value={pw}
							error={pwError}
							helperText={pwError ? "Wrong password" : " "}
							onChange={(e) => {
								setPw(e.target.value);
								setPwError(false);
							}}
						/>
					</DialogContent>
					<DialogActions>
						<Button onClick={closePw}>Cancel</Button>
						<Button type="submit" variant="contained" disabled={!pw}>
							Unlock
						</Button>
					</DialogActions>
				</form>
			</Dialog>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Typography variant="h6" gutterBottom>
					Quick Actions
				</Typography>
				<Alert severity="info" sx={{ mb: 2 }}>
					Use reset to clear the current workflow and return to landing.
				</Alert>
				<Button
					variant="outlined"
					startIcon={<RestoreIcon />}
					onClick={handleResetEverything}
				>
					Reset Workflow
				</Button>
			</Paper>

			<Box className="buttons">
				<Button variant="contained" startIcon={<ArrowBackIcon />} onClick={handleBack}>
					Back
				</Button>
			</Box>
		</Box>
	);
};

export default SettingsPage;
