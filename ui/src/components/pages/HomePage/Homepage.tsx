import { Container, Typography, Box, Button, Tooltip } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import anamikaLogo from "@/assets/images/anamika-logo.png";
import anamikaLogoDark from "@/assets/images/anamika-logo-dark.png";

/**
 * "ANAMIKA" expanded, as [emphasised initial, remainder] pairs.
 *
 * Reading the first element of each pair top to bottom spells ANAMIKA, which is
 * the whole point of the styling and the one thing that would be easy to break
 * silently while editing the wording.
 */
const ANAMIKA_EXPANSION: [string, string][] = [
	["AN", "onymization "],
	["A", "nd "],
	["M", "asking "],
	["", "for "],
	["I", "ntelligent "],
	["K", "nowledge "],
	["A", "nalytics"],
];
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
								{/*
								 * The expansion carries its acronym in orange, the way the
								 * logo does — AN·A·M·I·K·A. Split into initial/remainder pairs
								 * rather than written as prose so the emphasis cannot drift out
								 * of step with the letters it is meant to spell.
								 */}
								{ANAMIKA_EXPANSION.map(([initial, rest]) => (
									<Box component="span" key={initial + rest}>
										{initial && (
											<Box component="span" sx={{ color: "#f28a2a" }}>
												{initial}
											</Box>
										)}
										<Box
											component="span"
											sx={{ color: isDark ? "inherit" : "#000000" }}
										>
											{rest}
										</Box>
									</Box>
								))}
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
											Launch ANAMIKA
										</Button>
									</span>
								</Tooltip>
								<Button
									className="secondary-cta"
									onClick={handleOverviewOpen}
								>
									ANAMIKA Overview
								</Button>
							</Box>
						</Box>
						{/*
						 * The full lockup — emblem, wordmark and expansion — as supplied.
						 *
						 * An emblem-only crop is also built (anamika-mark*.png) and was used
						 * here first, on the reasoning that the <h1> alongside already spells
						 * the name out. That was the wrong call to make silently: the wordmark
						 * is the recognisable half of the brand, and dropping it read as the
						 * logo having lost its name. If the repetition ever grates, shorten the
						 * heading rather than amputating the logo.
						 */}
						<Box
							component="img"
							className="anamika-logo"
							src={isDark ? anamikaLogoDark : anamikaLogo}
							alt="Anamika — ANonymization And Masking for Intelligent Knowledge Analytics"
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
								Launch ANAMIKA
							</Button>
						</span>
					</Tooltip>
				</Box>
			</section>
		</Container>
	);
}

export default Homepage;
