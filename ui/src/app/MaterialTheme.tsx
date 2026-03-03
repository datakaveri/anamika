import { createTheme } from "@mui/material";

export const theme = createTheme({
	components: {
		MuiCardHeader: {
			styleOverrides: {
				root: {
					background:
						"linear-gradient(90deg, rgba(30,41,59,0.98) 0%, rgba(67,56,202,0.95) 100%)",
					color: "#f8fafc",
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
					borderRadius: 20,
				},
			},
		},
		MuiFormLabel: {
			styleOverrides: {
				root: {
					color: "#1e293b",
					fontSize: "20px",
				},
			},
		},
	},
	typography: {
		fontFamily: "Epilogue", // Use your custom font here
	},
});
