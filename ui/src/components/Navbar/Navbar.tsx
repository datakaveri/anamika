import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Container from "@mui/material/Container";
import { NavLink } from "react-router-dom";

import "./Navbar.scss";
import iudxLogoWhite from "../../assets/images/IUDX_logo_white.png";

function Navbar() {
	return (
		<AppBar position="sticky">
			<Container maxWidth="xl">
				<Toolbar disableGutters>
					<NavLink to={"/"}>
						<img
							className="navbarLogo"
							src={iudxLogoWhite}
							alt="IUDX_logo_white"
						/>
					</NavLink>
					<Box
						sx={{
							flexGrow: 1,
							display: { xs: "none", md: "flex" },
						}}
					></Box>
				</Toolbar>
			</Container>
		</AppBar>
	);
}
export default Navbar;
