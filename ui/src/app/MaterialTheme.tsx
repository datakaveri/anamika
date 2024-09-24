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
					marginBottom: "20px",
					backgroundColor: "#093664",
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
