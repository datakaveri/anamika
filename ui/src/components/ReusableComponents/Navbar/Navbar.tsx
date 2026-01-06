import { useState } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import "./Navbar.scss";
import iudxLogoWhite from "@/assets/images/IUDX_logo_white.png";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { Link } from "react-router-dom";
import { VpnKey as VpnKeyIcon } from "@mui/icons-material";
import JWTManagement from "@/components/ReusableComponents/JWTManagement/JWTManagement";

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

	return (
		<>
			<AppBar position="sticky">
				<Container maxWidth="xl">
					<Toolbar disableGutters>
						<Link to="/">
							<img
								style={{ cursor: "pointer" }}
								onClick={handleClick}
								className="navbarLogo"
								src={iudxLogoWhite}
								alt="IUDX_logo_white"
							/>
						</Link>

						<Box
							sx={{
								flexGrow: 1,
								display: { xs: "none", md: "flex" },
							}}
						/>

						<Box sx={{ display: "flex", alignItems: "center" }}>
							<Tooltip title="JWT Management">
								<IconButton
									color="inherit"
									onClick={handleOpenJwtDialog}
									sx={{ ml: 1 }}
								>
									<VpnKeyIcon />
								</IconButton>
							</Tooltip>
						</Box>
					</Toolbar>
				</Container>
			</AppBar>

			<JWTManagement open={jwtDialogOpen} onClose={handleCloseJwtDialog} />
		</>
	);
}

export default Navbar;
