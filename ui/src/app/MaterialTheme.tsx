import { createTheme } from "@mui/material";

export const theme = createTheme({
	components: {
		MuiCardHeader: {
			styleOverrides: {
				root: {
					backgroundColor: "#093664",
					color: "white",
					padding: 10,
				},
			},
		},
		MuiAppBar: {
			styleOverrides: {
				root: {
					marginBottom: "0",
					backgroundColor: "#ffffff",
					color: "#0f172a",
					borderBottom: "1px solid #e2e8f0",
					boxShadow: "0 2px 14px rgba(15, 23, 42, 0.08)",
				},
			},
		},
		MuiCard: {
			styleOverrides: {
				root: {
					// margin: "20px"
				},
			},
		},
		MuiFormLabel: {
			styleOverrides: {
				root: {
					color: "black",
					fontSize: "20px",
				},
			},
		},
	},
	typography: {
		fontFamily: "Epilogue", // Use your custom font here
	},
});
