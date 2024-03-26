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
		MuiCard: {
			styleOverrides: {
				root: {
					// margin: "20px"
				},
			},
		},
	},
});
