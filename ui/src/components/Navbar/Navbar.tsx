import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Container from "@mui/material/Container";
import "./Navbar.scss";
import iudxLogoWhite from "../../assets/images/IUDX_logo_white.png";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { Link } from "react-router-dom";

function Navbar() {
	const dispatch = useDispatch();

	const handleClick = () => {
		dispatch(incrementByAmount(1));
	};

	return (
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
				</Toolbar>
			</Container>
		</AppBar>
	);
}

export default Navbar;
