import { useState } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Button from "@mui/material/Button";
import "./Navbar.scss";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { clearToken } from "@/store/auth/authSlice";
import { clearStoredToken } from "@/utils/authStorage";
import { auth_ui_url } from "@/environments/environments";
import { Link } from "react-router-dom";
import {
	VpnKey as VpnKeyIcon,
	Logout as LogoutIcon,
} from "@mui/icons-material";
import JWTManagement from "@/components/ReusableComponents/JWTManagement/JWTManagement";
import cdpgLogo from "@/assets/images/CDPG.png";

function Navbar() {
	const dispatch = useDispatch();
	const [jwtDialogOpen, setJwtDialogOpen] = useState(false);

	const handleClick = () => {
		dispatch(incrementByAmount(1));
	};

	const handleOpenJwtDialog = () => {
		setJwtDialogOpen(true);
	};

	const handleCloseJwtDialog = () => {
		setJwtDialogOpen(false);
	};

	const handleLogout = () => {
		dispatch(clearToken());
		clearStoredToken();
		const redirectUri = encodeURIComponent(window.location.origin + "/");
		window.location.href = `${auth_ui_url}?redirect_uri=${redirectUri}`;
	};

	return (
		<>
			<AppBar position="sticky">
				<Container maxWidth="xl">
					<Toolbar disableGutters sx={{ minHeight: 82 }}>
						<Link to="/">
							<img
								style={{ cursor: "pointer" }}
								onClick={handleClick}
								className="navbarLogo"
								src={cdpgLogo}
								alt="CDPG_logo"
							/>
						</Link>

						<Box
							sx={{
								flexGrow: 1,
								display: { xs: "none", md: "flex" },
							}}
						/>

						<Box sx={{ display: "flex", alignItems: "center", gap: 10 }}>
							<Tooltip title="JWT Management">
								<IconButton
									color="primary"
									onClick={handleOpenJwtDialog}
									sx={{
										ml: 1,
										backgroundColor: "#eef2ff",
										border: "1px solid #c7d2fe",
										"&:hover": { backgroundColor: "#e0e7ff" },
									}}
								>
									<VpnKeyIcon />
								</IconButton>
							</Tooltip>
							<Button
								color="primary"
								size="small"
								startIcon={<LogoutIcon />}
								onClick={handleLogout}
								variant="outlined"
								sx={{
									borderColor: "#c7d2fe",
									color: "#1e1b4b",
									"&:hover": {
										borderColor: "#818cf8",
										backgroundColor: "#eef2ff",
									},
								}}
							>
								Log out
							</Button>
						</Box>
					</Toolbar>
				</Container>
			</AppBar>

			<JWTManagement open={jwtDialogOpen} onClose={handleCloseJwtDialog} />
		</>
	);
}

export default Navbar;
