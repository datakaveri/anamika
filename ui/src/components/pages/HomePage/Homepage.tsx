import { Container, Typography, Box, Button, Tooltip } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch, useSelector } from "react-redux";
import { useRef } from "react";
import anamikaLogo from "@/assets/images/anamika-logo.png";
import anamikaLogoDark from "@/assets/images/anamika-logo-dark.png";
import { selectIsAuthenticated } from "@/store/auth/authSlice";
import ParticleNetwork from "@/components/ReusableComponents/ParticleNetwork/ParticleNetwork";
import SpiderFlow from "@/pages/SpiderFlow";
import "./styles.scss";

const KEYWORDS = [
	"Anonymisation",
	"Differential Privacy",
	"Trusted Execution",
];

function Homepage() {
	const dispatch = useDispatch();
	const isAuthenticated = useSelector(selectIsAuthenticated);
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const overviewRef = useRef<HTMLElement>(null);

	const handleLaunch = () => {
		dispatch(incrementByAmount(2));
	};

	const handleOverviewOpen = () => {
		overviewRef.current?.scrollIntoView({ behavior: "smooth" });
	};

	return (
		<>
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
									sx={{
										color: isDark ? "inherit" : "#000000",
									}}
								>
									<span className="section-title-name">ANAMIKA</span>{" "}
									<Box
										component="span"
										className="section-title-descriptor"
										sx={{
											color: isDark
												? "rgba(226, 233, 245, 0.78)"
												: "rgba(15, 23, 42, 0.72)",
										}}
									>
										AI-Driven Context-Sensitive De-identification
									</Box>
								</Typography>
								<Box className="hero-keywords">
									{KEYWORDS.map((keyword) => (
										<Box
											component="span"
											className="keyword-chip"
											key={keyword}
										>
											{keyword}
										</Box>
									))}
								</Box>
								<Typography className="section-description">
									Connect, discover and anonymise with a
									secure platform for real-world public-good
									data workflows.
								</Typography>
								<Box className="hero-actions">
									<Tooltip
										title={
											isAuthenticated
												? ""
												: "Please login first"
										}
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
								<Typography
									className="hero-tagline"
									sx={{
										color: isDark
											? "rgba(226, 233, 245, 0.72)"
											: "rgba(15, 23, 42, 0.68)",
									}}
								>
									Why Anonymise when you can Anamikise?
								</Typography>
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

			</Container>
			<section
				className="homepage-overview-section"
				id="anamika-overview"
				ref={overviewRef}
			>
				<SpiderFlow />
			</section>
		</>
	);
}

export default Homepage;
