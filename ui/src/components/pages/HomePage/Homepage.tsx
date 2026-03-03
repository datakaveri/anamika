import { Container, Typography, Box, Button } from "@mui/material";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch } from "react-redux";
import homepageImage from "@/assets/images/logo.png";
import "./styles.scss";

function Homepage() {
	const dispatch = useDispatch();

	const handleLaunch = () => {
		dispatch(incrementByAmount(2));
	};

	return (
		<Container
			maxWidth={false}
			className="homepage-container"
			data-testid="homepage-container"
		>
			<section className="hero-section" data-testid="text-content">
				<Box
					component="img"
					className="spider-logo"
					alt="SPIDEr Logo"
					src={homepageImage}
				/>
				<Typography variant="h2" component="h1" className="hero-title">
					Secure Pipeline for Information
				</Typography>
				<Typography variant="h3" component="div" className="hero-title-accent">
					De-Identification with Encryption
				</Typography>
				<Typography className="hero-subtitle">
					Protect sensitive information while preserving data utility.
					SPIDEr enables organizations to safely share, anonymise, and
					publish data without compromising privacy.
				</Typography>
				<Box className="hero-actions">
					<Button className="primary-cta" onClick={handleLaunch}>
						Launch Platform
					</Button>
					<Button className="secondary-cta">View Platform Overview</Button>
				</Box>
			</section>

			<section className="value-section">
				<Box className="value-card">
					<Typography className="value-title">Privacy by Design</Typography>
					<Typography className="value-text">
						Built to enforce strong de-identification standards from
						the ground up.
					</Typography>
				</Box>
				<Box className="value-card">
					<Typography className="value-title">Scalable & Reliable</Typography>
					<Typography className="value-text">
						Designed to support production workloads and large
						datasets.
					</Typography>
				</Box>
				<Box className="value-card">
					<Typography className="value-title">Seamless Integration</Typography>
					<Typography className="value-text">
						Connect easily with existing data systems and workflows.
					</Typography>
				</Box>
			</section>

			<section className="enterprise-section">
				<Box className="enterprise-content">
					<Typography className="enterprise-title">
						Enterprise-Ready Privacy Infrastructure
					</Typography>
					<Typography className="enterprise-text">
						Whether publishing open data, enabling collaboration, or
						sharing internal datasets, SPIDEr ensures sensitive
						information remains protected while maintaining
						usability.
					</Typography>
				</Box>
			</section>

			<section className="final-cta-section">
				<Typography className="final-cta-title">
					Start Protecting Your Data Today
				</Typography>
				<Typography className="final-cta-subtext">
					Deploy secure anonymization workflows in minutes.
				</Typography>
				<Button
					className="primary-cta final-launch"
					onClick={handleLaunch}
					data-testid="homepage-start-button"
				>
					Launch Platform
				</Button>
			</section>
		</Container>
	);
}

export default Homepage;
