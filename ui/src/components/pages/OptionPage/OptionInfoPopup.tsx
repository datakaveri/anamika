import { Box, Paper, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { popupPaperSx } from "./optionPage.styles";

type OptionInfoPopupProps = {
	open: boolean;
	position: { top: number; left: number };
	title: string;
	content: string;
};

const OptionInfoPopup = ({
	open,
	position,
	title,
	content,
}: OptionInfoPopupProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	return (
		<Paper elevation={8} sx={popupPaperSx(open, position.top, position.left, isDark)}>
			<Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
				{title}
			</Typography>
			<Box
				component="pre"
				sx={{
					m: 0,
					p: 1.5,
					borderRadius: "10px",
					backgroundColor: "#0b1220",
					color: "#dbeafe",
					fontSize: "0.78rem",
					whiteSpace: "pre-wrap",
					border: "1px solid #1e293b",
				}}
			>
				{content}
			</Box>
		</Paper>
	);
};

export default OptionInfoPopup;
