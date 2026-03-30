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
					backgroundColor: "transparent",
					color: "#0f172a",
					borderBottom: "none",
					boxShadow: "none",
					backdropFilter: "none",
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
		MuiButton: {
			styleOverrides: {
				root: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
					fontWeight: 600,
					textTransform: "none",
				},
			},
		},
		MuiInputBase: {
			styleOverrides: {
				root: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
				},
				input: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
				},
			},
		},
		MuiSelect: {
			styleOverrides: {
				select: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
				},
			},
		},
		MuiTypography: {
			styleOverrides: {
				root: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
				},
			},
		},
	},
	typography: {
		fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
	},
});
