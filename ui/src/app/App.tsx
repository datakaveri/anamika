import { BrowserRouter } from "react-router-dom";
import Router from "./Router";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { theme } from "./MaterialTheme";
import AuthBootstrap from "@/components/AuthBootstrap";
import AuthGuard from "@/components/AuthGuard";
import { useEffect, useMemo, useState } from "react";
import { bindThemeModeEvents, getInitialThemeMode, ThemeMode } from "./themeMode";
import "./App.scss";

function App() {
	const [mode, setMode] = useState<ThemeMode>(getInitialThemeMode);

	useEffect(() => {
		return bindThemeModeEvents(setMode);
	}, []);

	const appTheme = useMemo(
		() =>
			createTheme(theme, {
				palette: {
					mode,
				},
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
