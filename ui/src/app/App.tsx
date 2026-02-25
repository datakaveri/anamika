import { BrowserRouter } from "react-router-dom";
import Router from "./Router";
import { ThemeProvider } from "@mui/material";
import { theme } from "./MaterialTheme";
import AuthBootstrap from "@/components/AuthBootstrap";
import AuthGuard from "@/components/AuthGuard";
import "./App.scss";

function App() {
	return (
		<ThemeProvider theme={theme}>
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
