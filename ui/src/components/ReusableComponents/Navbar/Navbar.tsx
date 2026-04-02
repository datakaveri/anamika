import { useEffect, useState } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Button from "@mui/material/Button";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import "./Navbar.scss";
import { useDispatch, useSelector } from "react-redux";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { clearToken, selectIsAuthenticated } from "@/store/auth/authSlice";
import { clearStoredToken } from "@/utils/authStorage";
import { auth_ui_url } from "@/environments/environments";
import { Link } from "react-router-dom";
import {
	AccountCircle as AccountCircleIcon,
	Badge as BadgeIcon,
	History as HistoryIcon,
	RestartAlt as RestartAltIcon,
	Settings as SettingsIcon,
	VpnKey as VpnKeyIcon,
	Logout as LogoutIcon,
} from "@mui/icons-material";
import JWTManagement from "@/components/ReusableComponents/JWTManagement/JWTManagement";
import cdpgLogo from "@/assets/images/CDPG.png";
import { RootState } from "@/store/store";
import { clearOutput } from "@/store/output/outputSlice";

function Navbar() {
	const dispatch = useDispatch();
	const pageStep = useSelector((state: RootState) => state.counter.value);
	const accessToken = useSelector((state: RootState) => state.auth.accessToken);
	const isAuthenticated = useSelector(selectIsAuthenticated);
	const [jwtDialogOpen, setJwtDialogOpen] = useState(false);
	const [isScrolled, setIsScrolled] = useState(false);
	const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
	const isMenuOpen = Boolean(menuAnchorEl);

	const getUserDisplayName = () => {
		if (!accessToken) return "User";
		try {
			const payloadBase64 = accessToken.split(".")[1] || "";
			const normalized = payloadBase64.replace(/-/g, "+").replace(/_/g, "/");
			const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
			const payload = JSON.parse(atob(padded));
			return (
				payload?.name ||
				payload?.preferred_username ||
				payload?.email ||
				payload?.sub ||
				"User"
			);
		} catch {
			return "User";
		}
	};

	useEffect(() => {
		const onScroll = () => {
			setIsScrolled(window.scrollY > 24);
		};
		onScroll();
		window.addEventListener("scroll", onScroll, { passive: true });
		return () => window.removeEventListener("scroll", onScroll);
	}, []);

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

	const handleLogin = () => {
		const redirectUri = encodeURIComponent(window.location.origin + "/");
		window.location.href = `${auth_ui_url}?redirect_uri=${redirectUri}`;
	};

	const handleResetFlow = () => {
		dispatch(clearOutput());
		sessionStorage.removeItem("spider.outputContainerUrl");
		sessionStorage.removeItem("spider.historyOutputMode");
		sessionStorage.removeItem("spider.historyFormSnapshot");
		dispatch(resets());
		window.location.href = `${window.location.origin}/`;
	};

	const handleOpenUserMenu = (event: React.MouseEvent<HTMLElement>) => {
		setMenuAnchorEl(event.currentTarget);
	};

	const handleCloseUserMenu = () => {
		setMenuAnchorEl(null);
	};

	const handleOpenSettingsPage = () => {
		sessionStorage.setItem("spider.settingsPreviousStep", String(pageStep));
		dispatch(incrementByAmount(10));
		handleCloseUserMenu();
	};

	const handleOpenRunHistoryPage = () => {
		sessionStorage.setItem("spider.historyPreviousStep", String(pageStep));
		dispatch(incrementByAmount(11));
		handleCloseUserMenu();
	};

	return (
		<>
			<AppBar
				position="fixed"
				elevation={0}
				className={`navbar-root ${isScrolled ? "navbar-root--scrolled" : ""}`}
			>
				<Container maxWidth={false} disableGutters className="navbar-container">
					<Toolbar disableGutters className="navbar-toolbar">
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

						<Box className="navbar-actions">
							{isAuthenticated ? (
								<>
									<Button
										color="inherit"
										size="small"
										startIcon={<RestartAltIcon />}
										onClick={handleResetFlow}
										variant="outlined"
										className="navbar-reset-button"
									>
										Reset
									</Button>
									<Tooltip title="Account">
										<IconButton
											color="inherit"
											onClick={handleOpenUserMenu}
											className="navbar-icon-button"
										>
											<AccountCircleIcon />
										</IconButton>
									</Tooltip>
								</>
							) : (
								<Button
									color="inherit"
									size="small"
									startIcon={<AccountCircleIcon />}
									onClick={handleLogin}
									variant="outlined"
									className="navbar-login-button"
								>
									Login
								</Button>
							)}
						</Box>
					</Toolbar>
				</Container>
			</AppBar>

			<Menu
				anchorEl={menuAnchorEl}
				open={isMenuOpen && isAuthenticated}
				onClose={handleCloseUserMenu}
				anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
				transformOrigin={{ vertical: "top", horizontal: "right" }}
			>
				<MenuItem disabled>
					<ListItemIcon>
						<BadgeIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>{getUserDisplayName()}</ListItemText>
				</MenuItem>
				<Divider />
				<MenuItem onClick={handleOpenSettingsPage}>
					<ListItemIcon>
						<SettingsIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>Settings</ListItemText>
				</MenuItem>
				<MenuItem onClick={handleOpenRunHistoryPage}>
					<ListItemIcon>
						<HistoryIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>Run History</ListItemText>
				</MenuItem>
				<MenuItem
					onClick={() => {
						handleCloseUserMenu();
						handleOpenJwtDialog();
					}}
				>
					<ListItemIcon>
						<VpnKeyIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>JWT</ListItemText>
				</MenuItem>
				<MenuItem
					onClick={() => {
						handleCloseUserMenu();
						handleLogout();
					}}
				>
					<ListItemIcon>
						<LogoutIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>Logout</ListItemText>
				</MenuItem>
			</Menu>

			<JWTManagement open={jwtDialogOpen} onClose={handleCloseJwtDialog} />
		</>
	);
}

export default Navbar;
