import { ThemeProvider } from "@emotion/react";
import { theme } from "./theme";
import { MouseEventHandler, ReactNode } from "react";
import Button from "@mui/material/Button";
import { useTheme } from "@mui/material/styles";

interface Props {
	children: string;
	onClick: MouseEventHandler<HTMLButtonElement>;
	startIcon?: ReactNode;
	endIcon?: ReactNode;
	className?: string;
	color?: string;
	disabled?: boolean;
}

const CustomButton = ({
	children,
	onClick,
	startIcon,
	endIcon,
	className,
	color,
	disabled,
	...props
}: Props) => {
	/*
	 * Read before the local ThemeProvider below, which is deliberately a
	 * light-only theme — so useTheme() here resolves against the app's, not its
	 * own, and this is the only place the button learns the real mode.
	 */
	const isDark = useTheme().palette.mode === "dark";
	// The hover is an inversion: fill goes to the page, ink and outline to the
	// accent. On a dark page that ground is the panel, not white.
	const hoverBg = isDark ? "#121926" : "white";
	return (
		<ThemeProvider theme={theme}>
			<Button
				className={className}
				variant="contained"
				color="primary"
				size="large"
				onClick={onClick}
				startIcon={startIcon}
				endIcon={endIcon}
				disabled={disabled}
				sx={{
					mt: 2,
					backgroundColor: color,
					"&:hover": {
						backgroundColor: hoverBg,
						color: color,
						outline: `2px solid ${color}`,
					},
				}}
				{...props}
			>
				{children}
			</Button>
		</ThemeProvider>
	);
};

export default CustomButton;
