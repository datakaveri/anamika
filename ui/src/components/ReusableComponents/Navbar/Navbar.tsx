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
import Typography from "@mui/material/Typography";
import { Chip } from "@mui/material";
import Drawer from "@mui/material/Drawer";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import "./Navbar.scss";
import { useDispatch, useSelector } from "react-redux";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { clearToken, selectIsAuthenticated, selectIsDevMock } from "@/store/auth/authSlice";
import {
	clearStoredToken,
	clearStoredRefreshToken,
	setSignedOut,
	clearSignedOut,
} from "@/utils/authStorage";
import { sso_login_url } from "@/environments/environments";
import { Link, useNavigate } from "react-router-dom";
import {
	AccountCircle as AccountCircleIcon,
	Badge as BadgeIcon,
	DarkMode as DarkModeIcon,
	History as HistoryIcon,
	LightMode as LightModeIcon,
	RestartAlt as RestartAltIcon,
	Settings as SettingsIcon,
	VpnKey as VpnKeyIcon,
	Logout as LogoutIcon,
	BugReport as BugReportIcon,
	Menu as MenuIcon,
	Home as HomeIcon,
	Explore as ExploreIcon,
	MenuBook as MenuBookIcon,
	Download as DownloadIcon,
	DocumentScanner as DocumentScannerIcon,
} from "@mui/icons-material";
import { useDevMode } from "@/utils/devMode";
import { ANAMIKA_AO_URL } from "@/environments/environments";
import JWTManagement from "@/components/ReusableComponents/JWTManagement/JWTManagement";
import ReportIssueDialog from "@/components/ReusableComponents/ReportIssue/ReportIssueDialog";
import cdpgLogo from "@/assets/images/CDPG.png";
import iiscLogo from "@/assets/images/iisc-logo.png";
import meityLogo from "@/assets/images/meity-logo.png";
import { RootState } from "@/store/store";
import { clearOutput } from "@/store/output/outputSlice";


/** Every wizard-state key this app parks in sessionStorage is `spider.`-prefixed. */
const clearSpiderSessionState = () => {
	Object.keys(sessionStorage)
		.filter((key) => key.startsWith("spider."))
		.forEach((key) => sessionStorage.removeItem(key));
};

function Navbar() {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const pageStep = useSelector((state: RootState) => state.counter.value);
	const accessToken = useSelector((state: RootState) => state.auth.accessToken);
	const isAuthenticated = useSelector(selectIsAuthenticated);
	// The dev bypass makes isAuthenticated true so the flow is reachable, but it
	// holds no token — keep Login offered so a real session can still be started
	// when a TEE run is needed.
	const isDevMock = useSelector(selectIsDevMock);
	// Settings → Developer mode adds the Document OCR entry.
	const devMode = useDevMode();
	const [isDark, setIsDark] = useState(localStorage.getItem("ui-theme-mode") === "dark");
	const [jwtDialogOpen, setJwtDialogOpen] = useState(false);
	const [reportDialogOpen, setReportDialogOpen] = useState(false);
	const [isScrolled, setIsScrolled] = useState(false);
	const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
	const [publicationsAnchorEl, setPublicationsAnchorEl] = useState<null | HTMLElement>(null);
	// Phone-only. The centre nav is hidden below md, so without this drawer
	// there is no way to reach Overview or Publications on a phone at all.
	const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
	const isMenuOpen = Boolean(menuAnchorEl);
	const isPublicationsOpen = Boolean(publicationsAnchorEl);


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

	/**
	 * Log out into the logged-out SPIDEr home page — no bounce to a login host.
	 *
	 * This ends the local session only. Keycloak's end_session_endpoint refuses
	 * any post_logout_redirect_uri back to this app ("Invalid redirect uri" for
	 * client p3dx-aaa), so a full IdP logout could not return the user here; the
	 * platform session survives and the next Login will not re-prompt for a
	 * password until Keycloak's own session expires.
	 *
	 * setSignedOut() is what keeps this from undoing itself: AuthBootstrap
	 * redirects to SSO whenever it finds no token, so without the flag the reload
	 * below would sign the user straight back in.
	 */
	const handleLogout = () => {
		dispatch(clearToken());
		clearStoredToken();
		clearStoredRefreshToken();
		setSignedOut();
		dispatch(clearOutput());
		dispatch(resets());
		clearSpiderSessionState();
		// Reload rather than re-render: wizard state is spread across many slices
		// and only a fresh load guarantees the next user starts from a clean app.
		window.location.assign(`${window.location.origin}/`);
	};

	/**
	 * One way in, the same one AuthBootstrap uses: the p3dx-aaa SSO route, which
	 * redirects to the IUDX platform login and returns with a token.
	 *
	 * No redirect_uri is appended — that route builds its own callback and PKCE
	 * state and ignores the parameter. On localhost the round trip therefore lands
	 * on the deployed app rather than back here, which is why the warning exists.
	 */
	const handleLogin = () => {
		clearSignedOut();
		if (
			window.location.hostname === "localhost" ||
			window.location.hostname === "127.0.0.1"
		) {
			console.warn(
				"[auth] SSO returns to the deployed app, not localhost — the callback " +
					"is fixed on the auth backend. To work signed in locally, copy " +
					"auth_access_token from the deployed app into VITE_DEV_ACCESS_TOKEN " +
					"in .env.local, or set VITE_AUTH_MOCK=true."
			);
		}
		window.location.assign(sso_login_url);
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

	const handleToggleDarkMode = () => {
		window.dispatchEvent(new CustomEvent("toggle-theme-mode"));
		setIsDark((prev) => !prev);
		handleCloseUserMenu();
	};

	const handleOpenSettingsPage = () => {
		sessionStorage.setItem("spider.settingsPreviousStep", String(pageStep));
		dispatch(incrementByAmount(11));
		handleCloseUserMenu();
	};

	const handleOpenRunHistoryPage = () => {
		sessionStorage.setItem("spider.historyPreviousStep", String(pageStep));
		dispatch(incrementByAmount(12));
		handleCloseUserMenu();
	};

	const handleHome = () => {
		dispatch(incrementByAmount(1));
		window.location.href = `${window.location.origin}/`;
	};

	const handleOverview = () => {
		navigate("/overview");
	};

const handlePublicationsOpen = (event: React.MouseEvent<HTMLElement>) => {
		setPublicationsAnchorEl(event.currentTarget);
	};

	const handlePublicationsClose = () => {
		setPublicationsAnchorEl(null);
	};

	/**
	 * Drawer destinations. Publications routes to the full /publications page
	 * rather than reproducing the desktop dropdown — that menu is a fixed
	 * 480px panel of four multi-line citations, which does not fit a phone,
	 * and the route renders the same papers with room to read them.
	 */
	const mobileNavItems: {
		label: string;
		icon: React.ReactNode;
		onClick: () => void;
		disabled?: boolean;
	}[] = [
		{ label: "Home", icon: <HomeIcon fontSize="small" />, onClick: handleHome },
		{ label: "Overview", icon: <ExploreIcon fontSize="small" />, onClick: handleOverview },
		{
			label: "Publications",
			icon: <MenuBookIcon fontSize="small" />,
			onClick: () => navigate("/publications"),
		},
		{
			label: "Downloads",
			icon: <DownloadIcon fontSize="small" />,
			onClick: () => {},
			disabled: true,
		},
		// Only when the AO path is built in (VITE_ANAMIKA_AO_URL); absent otherwise.
		...(ANAMIKA_AO_URL
			? [{ label: "Confidential compute", icon: <DocumentScannerIcon fontSize="small" />, onClick: () => navigate("/anamika") }]
			: []),
		...(devMode
			? [{ label: "Document OCR", icon: <DocumentScannerIcon fontSize="small" />, onClick: () => navigate("/dev/ocr") }]
			: []),
	];

	return (
		<>
			<AppBar
				position="fixed"
				elevation={0}
				className={`navbar-root ${isScrolled ? "navbar-root--scrolled" : ""}`}
			>
				<Container maxWidth={false} disableGutters className="navbar-container">
					<Toolbar disableGutters className="navbar-toolbar">
						<Box sx={{ display: "flex", alignItems: "center", gap: { xs: 1, md: 2 } }}>
							<Link to="/">
								<img
									style={{ cursor: "pointer" }}
									onClick={handleClick}
									className="navbarLogo"
									src={cdpgLogo}
									alt="CDPG_logo"
								/>
							</Link>

							{/* The institution and the ministry behind CDPG. Hidden on
							    phones, where three lockups leave no room for the nav. */}
							<Box
								sx={{
									display: { xs: "none", md: "flex" },
									alignItems: "center",
									gap: 2,
									pl: 2,
									borderLeft: "1px solid",
									borderColor: "divider",
								}}
							>
								<img className="navbarPartnerLogo" src={iiscLogo} alt="Indian Institute of Science" />
								<img
									className="navbarPartnerLogo navbarPartnerLogo--wide"
									src={meityLogo}
									alt="Ministry of Electronics and Information Technology"
								/>
							</Box>
						</Box>

						<Box
							sx={{
								flexGrow: 1,
								display: { xs: "none", md: "flex" },
								justifyContent: "center",
								alignItems: "center",
								gap: 0.5,
							}}
							className="navbar-center-nav"
						>
							<Button color="inherit" onClick={handleHome} className="navbar-nav-button">
								Home
							</Button>
							<Button color="inherit" onClick={handleOverview} className="navbar-nav-button">
								Overview
							</Button>
							<Button color="inherit" onClick={handlePublicationsOpen} className="navbar-nav-button">
								Publications
							</Button>
							<Tooltip title="Coming soon">
								<span>
									<Button color="inherit" disabled className="navbar-nav-button">
										Downloads
									</Button>
								</span>
							</Tooltip>
							{devMode && (
								<Button color="inherit" onClick={() => navigate("/dev/ocr")} className="navbar-nav-button">
									OCR
									<Chip label="DEV" size="small" color="secondary" sx={{ ml: 0.75, height: 18, fontSize: 10 }} />
								</Button>
							)}
						</Box>

						<Box className="navbar-actions">
							{/* Phone-only entry point to the nav links the centre bar
							    drops below md. `md: none` keeps it out of the desktop
							    tree entirely. */}
							<IconButton
								color="inherit"
								aria-label="Open navigation menu"
								onClick={() => setIsMobileNavOpen(true)}
								className="navbar-icon-button"
								sx={{ display: { xs: "inline-flex", md: "none" } }}
							>
								<MenuIcon />
							</IconButton>
							<Tooltip title="Report an issue">
								<IconButton
									color="inherit"
									onClick={() => setReportDialogOpen(true)}
									className="navbar-icon-button"
								>
									<BugReportIcon />
								</IconButton>
							</Tooltip>
							{isAuthenticated && !isDevMock ? (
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

			{/* Mobile navigation. Rendered unconditionally but only reachable
			    from the md-hidden hamburger, so it never appears on desktop. */}
			<Drawer
				anchor="right"
				open={isMobileNavOpen}
				onClose={() => setIsMobileNavOpen(false)}
				PaperProps={{ sx: { width: 270, maxWidth: "82vw", pt: 1 } }}
			>
				<Box sx={{ px: 2, py: 1.5 }}>
					<Typography variant="overline" color="text.secondary">
						Navigation
					</Typography>
				</Box>
				<Divider />
				<List>
					{mobileNavItems.map((item) => (
						<ListItemButton
							key={item.label}
							className="navbar-drawer-item"
							disabled={item.disabled}
							onClick={() => {
								setIsMobileNavOpen(false);
								item.onClick();
							}}
						>
							<ListItemIcon sx={{ minWidth: 38 }}>{item.icon}</ListItemIcon>
							<ListItemText
								primary={item.label}
								secondary={item.disabled ? "Coming soon" : undefined}
							/>
						</ListItemButton>
					))}
				</List>
				<Divider />
				{/* The partner lockups are dropped from the mobile bar for space;
				    the drawer is where they still get to be seen. */}
				<Box
					sx={{
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						gap: 2,
						px: 2,
						py: 2.5,
					}}
				>
					<img
						className="navbarPartnerLogo"
						style={{ height: 40 }}
						src={iiscLogo}
						alt="Indian Institute of Science"
					/>
					<img
						className="navbarPartnerLogo navbarPartnerLogo--wide"
						style={{ height: 34 }}
						src={meityLogo}
						alt="Ministry of Electronics and Information Technology"
					/>
				</Box>
			</Drawer>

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
				<MenuItem onClick={handleToggleDarkMode}>
					<ListItemIcon>
						{isDark ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
					</ListItemIcon>
					<ListItemText>{isDark ? "Light Mode" : "Dark Mode"}</ListItemText>
				</MenuItem>
				<MenuItem
					onClick={() => {
						handleCloseUserMenu();
						setReportDialogOpen(true);
					}}
				>
					<ListItemIcon>
						<BugReportIcon fontSize="small" />
					</ListItemIcon>
					<ListItemText>Report an issue</ListItemText>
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

			<Menu
				anchorEl={publicationsAnchorEl}
				open={isPublicationsOpen}
				onClose={handlePublicationsClose}
				anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
				transformOrigin={{ vertical: "top", horizontal: "center" }}
				PaperProps={{ sx: { width: 480, maxWidth: "90vw" } }}
			>
				<MenuItem 
					onClick={() => window.open("https://arxiv.org/abs/2505.03529", "_blank")}
					sx={{ alignItems: "flex-start", py: 1.5 }}
				>
					<Box>
						<Typography variant="subtitle2" fontWeight={700}>
							SKALD: Scalable K-Anonymisation for Large Datasets
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Kailash Reddy, Novoneel Chakraborty, Amogh Dharmavaram, Anshoo Tandon
						</Typography>
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							IUDX/CDPG (FSID), IISc Bengaluru
						</Typography>
					</Box>
				</MenuItem>
				<Divider />
				<MenuItem
					onClick={() => window.open("https://arxiv.org/abs/2412.09222", "_blank")}
					sx={{ alignItems: "flex-start", py: 1.5 }}
				>
					<Box>
						<Typography variant="subtitle2" fontWeight={700}>
							Building a Privacy Web with SPIDEr
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Novoneel Chakraborty, Anshoo Tandon, Kailash Reddy, Kaushal Kirpekar
						</Typography>
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							December 2024 · DOI: 10.48550/arXiv.2412.09222 · CC BY-SA 4.0
						</Typography>
					</Box>
				</MenuItem>
				<Divider />
				<MenuItem
					onClick={() => window.open("https://arxiv.org/abs/2502.04749", "_blank")}
					sx={{ alignItems: "flex-start", py: 1.5 }}
				>
					<Box>
						<Typography variant="subtitle2" fontWeight={700}>
							Bounding User Contributions for User-Level Differentially Private Mean
							Estimation
						</Typography>
						<Typography variant="body2" color="text.secondary">
							V. Arvind Rameshwar, Anshoo Tandon
						</Typography>
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							February 2025 · DOI: 10.48550/arXiv.2502.04749
						</Typography>
					</Box>
				</MenuItem>
				<Divider />
				<MenuItem
					onClick={() => window.open("https://arxiv.org/abs/2603.26963", "_blank")}
					sx={{ alignItems: "flex-start", py: 1.5 }}
				>
					<Box>
						<Typography variant="subtitle2" fontWeight={700}>
							On the Optimal Number of Grids for Differentially Private Non-Interactive
							K-Means Clustering
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Gokularam Muthukrishnan, Anshoo Tandon
						</Typography>
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							March 2026 · DOI: 10.48550/arXiv.2603.26963
						</Typography>
					</Box>
				</MenuItem>
			</Menu>

			<JWTManagement open={jwtDialogOpen} onClose={handleCloseJwtDialog} />

			<ReportIssueDialog
				open={reportDialogOpen}
				onClose={() => setReportDialogOpen(false)}
			/>
		</>
	);
}

export default Navbar;
