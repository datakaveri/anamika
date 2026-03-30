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
					minHeight: "100vh",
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
