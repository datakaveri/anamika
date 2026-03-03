import { BrowserRouter } from "react-router-dom";
import Router from "./Router";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { theme } from "./MaterialTheme";
import AuthBootstrap from "@/components/AuthBootstrap";
import AuthGuard from "@/components/AuthGuard";
import { useEffect, useMemo, useState } from "react";
import "./App.scss";

function App() {
	const [mode, setMode] = useState<"light" | "dark">(() => {
		const stored = localStorage.getItem("ui-theme-mode");
		return stored === "dark" ? "dark" : "light";
	});

	useEffect(() => {
		const handleToggleTheme = () => {
			setMode((prev) => {
				const next = prev === "light" ? "dark" : "light";
				localStorage.setItem("ui-theme-mode", next);
				return next;
			});
		};
		window.addEventListener("toggle-theme-mode", handleToggleTheme);
		return () => {
			window.removeEventListener("toggle-theme-mode", handleToggleTheme);
		};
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
