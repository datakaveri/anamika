import { ThemeProvider } from "@emotion/react";
import { theme } from "./theme";
import { MouseEventHandler, ReactNode } from "react";
import Button from "@mui/material/Button";

interface Props {
	children: string;
	onClick: MouseEventHandler<HTMLButtonElement>;
	startIcon?: ReactNode;
	endIcon?: ReactNode;
	className?: string;
	color?: string;
}

const CustomButton = ({
	children,
	onClick,
	startIcon,
	endIcon,
	className,
	color,
	...props
}: Props) => {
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
				sx={{
					mt: 2,
					backgroundColor: color,
					"&:hover": {
						backgroundColor: "white",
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
