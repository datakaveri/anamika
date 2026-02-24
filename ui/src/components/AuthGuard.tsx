import { useEffect, ReactNode } from "react";
import { useSelector } from "react-redux";
import {
	selectIsAuthenticated,
	selectAuthStatus,
} from "@/store/auth/authSlice";
import { auth_ui_url } from "@/environments/environments";
import { Box, Typography, CircularProgress } from "@mui/material";

interface AuthGuardProps {
	children: ReactNode;
}

const REDIRECT_DELAY_MS = 1500;
//TODO - Seperate Styles from main file
export default function AuthGuard({ children }: AuthGuardProps) {
	const isAuthenticated = useSelector(selectIsAuthenticated);
	const status = useSelector(selectAuthStatus);

	useEffect(() => {
		if (status === "idle") return;

		const shouldRedirect = !isAuthenticated || status === "unauthenticated";

		if (shouldRedirect) {
			const redirectUri = encodeURIComponent(
				window.location.origin + window.location.pathname + window.location.search
			);
			if (!auth_ui_url) {
				console.error("AuthGuard: auth_ui_url is not configured");
				return;
			}
			const targetUrl = `${auth_ui_url}?redirect_uri=${redirectUri}`;

			const timer = setTimeout(() => {
				window.location.href = targetUrl;
			}, REDIRECT_DELAY_MS);

			return () => clearTimeout(timer);
		}
	}, [isAuthenticated, status]);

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

	if (!isAuthenticated) {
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
				<Typography variant="h6" color="text.secondary">
					Please log in
				</Typography>
				<Typography variant="body2" color="text.secondary">
					Redirecting to login...
				</Typography>
			</Box>
		);
	}

	return <>{children}</>;
}
