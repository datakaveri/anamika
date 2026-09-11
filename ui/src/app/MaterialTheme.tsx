import { createTheme } from "@mui/material";

export const theme = createTheme({
	components: {
		/*
		 * Page headings, everywhere.
		 *
		 * These used to render as a full-width dark gradient banner, which made
		 * every CardHeader page look like a different product from the ones that
		 * write their heading as plain text (the technique chooser, say). One
		 * heading style for the whole wizard instead: the chooser's.
		 */
		MuiCardHeader: {
			styleOverrides: {
				root: {
					background: "transparent",
					color: "inherit",
					padding: "0 0 12px",
				},
				title: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
					fontSize: "2.125rem",
					lineHeight: 1.235,
					fontWeight: 700,
					color: "#1e3a8a",
				},
				subheader: {
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
					fontSize: "1rem",
					color: "#475569",
					marginTop: 4,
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
