import { BrowserRouter } from "react-router-dom";
import Router from "./Router";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { theme } from "./MaterialTheme";
import AuthBootstrap from "@/components/AuthBootstrap";
import AuthGuard from "@/components/AuthGuard";
import { useEffect, useMemo, useState } from "react";
import { bindThemeModeEvents, getInitialThemeMode, ThemeMode } from "./themeMode";
import "./App.scss";
import "./dark-theme.scss";
// Last, so its max-width:899px rules win ties without !important. Every rule
// in it is inside a mobile media query — desktop rendering is unaffected.
import "./mobile.scss";

function App() {
	const [mode, setMode] = useState<ThemeMode>(getInitialThemeMode);

	useEffect(() => {
		return bindThemeModeEvents(setMode);
	}, []);

	useEffect(() => {
		document.documentElement.setAttribute("data-theme", mode);
	}, [mode]);

	const appTheme = useMemo(
		() =>
			createTheme(theme, {
				palette: mode === "dark" ? {
					mode: "dark",
					background: { default: "#090d16", paper: "#121926" },
					primary:    { main: "#2dd4a7", contrastText: "#090d16" },
					secondary:  { main: "#f2a93b", contrastText: "#090d16" },
					error:      { main: "#ff7a59" },
					divider:    "#1c2a3e",
					text:       { primary: "#dde6f0", secondary: "#8090a8", disabled: "rgba(221,230,240,0.38)" },
					// createTheme(theme, …) merges into the already-built LIGHT theme, and
					// MUI derives `action` only once, from the first mode it sees, so
					// without this the dark theme kept black-based icon, hover and disabled
					// colours: icon buttons, unselected toggles and disabled buttons were
					// near-invisible black on the dark surface. Same alphas as MUI's dark
					// defaults, on the theme's own text colour instead of pure white.
					action: {
						active: "rgba(221,230,240,0.72)",
						hover: "rgba(221,230,240,0.08)",
						selected: "rgba(221,230,240,0.16)",
						focus: "rgba(221,230,240,0.12)",
						disabled: "rgba(221,230,240,0.38)",
						disabledBackground: "rgba(221,230,240,0.10)",
					},
				} : { mode: "light" },
				...(mode === "dark" ? {
					components: {
						MuiFormLabel: {
							styleOverrides: { root: { color: "#8090a8" } },
						},
						MuiAppBar: {
							styleOverrides: { root: { color: "#dde6f0" } },
						},
						MuiOutlinedInput: {
							styleOverrides: { root: { color: "#dde6f0" } },
						},
						MuiInputLabel: {
							styleOverrides: { root: { color: "#8090a8" } },
						},
						// The light theme's navy heading disappears on the dark
						// chrome; the rest of the heading treatment carries over.
						MuiCardHeader: {
							styleOverrides: {
								title: { color: "#dde6f0" },
								subheader: { color: "#8090a8" },
							},
						},
					},
				} : {}),
			}),
		[mode],
	);

	return (
		<ThemeProvider theme={appTheme}>
			<CssBaseline />
			<BrowserRouter>
				<AuthBootstrap>
					<AuthGuard>
						<Router />
					</AuthGuard>
				</AuthBootstrap>
			</BrowserRouter>
		</ThemeProvider>
	);
}

export default App;
