import { BrowserRouter } from "react-router-dom";
import Router from "./Router";
import { ThemeProvider } from "@mui/material";
import { theme } from "./MaterialTheme";
import './App.scss'

function App() {
	return (
		<ThemeProvider theme={theme}>
			<BrowserRouter>
				<Router />
			</BrowserRouter>
		</ThemeProvider>
	);
}

export default App;
