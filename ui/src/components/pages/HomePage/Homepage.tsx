import { Container, Typography, Box, Button, Tooltip } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import homepageImage from "@/assets/images/logo.png";
import { selectIsAuthenticated } from "@/store/auth/authSlice";
import ParticleNetwork from "@/components/ReusableComponents/ParticleNetwork/ParticleNetwork";
import "./styles.scss";

function Homepage() {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const isAuthenticated = useSelector(selectIsAuthenticated);
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const featureCards = [
		{
			title: "Privacy by Design",
			description:
				"Built with de-identification-first controls to protect sensitive records at source.",
		},
		{
			title: "Multi-Flow Pipelines",
			description:
				"Run anonymisation and differential privacy workflows in one secure operational surface.",
		},
		{
			title: "Trusted Execution",
			description:
				"Execute protected transformations with key-governed runtime boundaries and traceability.",
		},
		{
			title: "Deployment Ready",
			description:
				"Designed for production teams with configuration-driven controls and output artifacts.",
		},
	];

	const handleLaunch = () => {
		dispatch(incrementByAmount(2));
	};

	const handleOverviewOpen = () => {
		navigate("/overview");
	};

	return (
		<Container
			maxWidth={false}
			className="homepage-container"
			data-testid="homepage-container"
			style={{ position: "relative" }}
		>
			<ParticleNetwork />
			<section className="landing-shell" data-testid="text-content">
				<Box className="landing-hero">
					<Box className="hero-header">
						<Box>
							<Typography
								variant="h2"
								component="h1"
								className="section-title"
							>
								<Box component="span" sx={{ color: isDark ? "inherit" : "#000000" }}>
									Secure Pipeline for Information{" "}
								</Box>
								<Box component="span" sx={{ color: "#f28a2a" }}>
									De-identification
								</Box>
								<Box component="span" sx={{ color: isDark ? "inherit" : "#000000" }}>
									{" "}
									with Encryption
								</Box>
							</Typography>
							<Typography className="section-description">
								Connect, discover and anonymise with a secure platform for
								real-world public-good data workflows.
							</Typography>
							<Box className="hero-actions">
								<Tooltip
									title={isAuthenticated ? "" : "Please login first"}
									disableHoverListener={isAuthenticated}
								>
									<span>
										<Button
											className="primary-cta"
											onClick={handleLaunch}
											disabled={!isAuthenticated}
										>
											Launch SPIDEr
										</Button>
									</span>
								</Tooltip>
								<Button
									className="secondary-cta"
									onClick={handleOverviewOpen}
								>
									SPIDEr Overview
								</Button>
							</Box>
						</Box>
						<Box
							className="spider-logo"
							role="img"
							aria-label="SPIDEr Logo"
							sx={
								{
									"--spider-logo-url": `url(${homepageImage})`,
								} as React.CSSProperties
							}
						/>
					</Box>
				</Box>
			</section>

			<section className="feature-section" id="feature-grid">
				<Typography className="section-badge">Platform Capabilities</Typography>
				<Typography className="section-title section-title-secondary">
					Built for Privacy-Preserving Data Workflows
				</Typography>
				<Typography className="section-description section-description-secondary">
					Explore core capabilities modeled on enterprise product patterns:
					visually structured, easy to scan, and ready for operational use.
				</Typography>

				<Box className="feature-grid">
					{featureCards.map((card) => (
						<Box className="feature-card" key={card.title}>
							<Box className="feature-content">
								<Typography className="feature-title">{card.title}</Typography>
								<Typography className="feature-description">
									{card.description}
								</Typography>
								<span className="feature-arrow" aria-hidden="true">
									↗
								</span>
							</Box>
						</Box>
					))}
				</Box>

				<Box className="final-cta-wrap">
					<Tooltip
						title={isAuthenticated ? "" : "Please login first"}
						disableHoverListener={isAuthenticated}
					>
						<span>
							<Button
								className="primary-cta"
								onClick={handleLaunch}
								data-testid="homepage-start-button"
								disabled={!isAuthenticated}
							>
								Launch SPIDEr
							</Button>
						</span>
					</Tooltip>
				</Box>
			</section>
		</Container>
	);
}

export default Homepage;
