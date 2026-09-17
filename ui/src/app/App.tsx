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
					text:       { primary: "#dde6f0", secondary: "#8090a8" },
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
