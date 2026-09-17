import { ReactNode } from "react";
import { useSelector } from "react-redux";
import { selectAuthStatus } from "@/store/auth/authSlice";
import { Box, Typography, CircularProgress } from "@mui/material";

interface AuthGuardProps {
	children: ReactNode;
}

export default function AuthGuard({ children }: AuthGuardProps) {
	const status = useSelector(selectAuthStatus);

	if (status === "idle") {
		return (
			<Box
				sx={{
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					// dvh on mobile: 100vh there is the viewport with the address
					// bar collapsed, so a 100vh splash is taller than the screen
					// and the spinner sits off-centre behind the browser chrome.
					minHeight: { xs: "100dvh", md: "100vh" },
					gap: 2,
				}}
			>
				<CircularProgress />
				<Typography variant="body2" color="text.secondary">
					Checking authentication...
				</Typography>
			</Box>
		);
	}

	return <>{children}</>;
}
