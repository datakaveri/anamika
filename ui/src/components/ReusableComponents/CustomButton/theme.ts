import { createTheme } from "@mui/material";

export const theme = createTheme({
	components: {
		MuiButton: {
			styleOverrides: {
				root: {
					backgroundColor: "#093664",
					textTransform: "none",
					borderRadius: "20px",
					// fontWeight: "700",
					"&:hover": {
						backgroundColor: "white",
						color: "#093664",
						outline: "2px solid #093664",
					},
					fontFamily: '"Epilogue","DM Sans","Segoe UI",sans-serif',
					fontWeight: 600,
				},
			},
		},
	},
});
