import { Box, Button, Card, CardContent, Chip, Typography } from "@mui/material";
import { useNavigate } from "react-router-dom";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import "./Publications.scss";

interface Paper {
	title: string;
	authors: string;
	venue?: string;
	doi?: string;
	license?: string;
	link?: string;
	linkLabel?: string;
}

const papers: Paper[] = [
	{
		title: "SKALD: Scalable K-Anonymisation for Large Datasets",
		authors: "Kailash Reddy, Novoneel Chakraborty, Amogh Dharmavaram, Anshoo Tandon",
		venue: "IUDX/CDPG (FSID), IISc Bengaluru",
	},
	{
		title: "Building a Privacy Web with SPIDEr — Secure Pipeline for Information De-Identification with End-to-End Encryption",
		authors: "Novoneel Chakraborty, Anshoo Tandon, Kailash Reddy, Kaushal Kirpekar",
		venue: "December 2024",
		doi: "10.48550/arXiv.2412.09222",
		license: "CC BY-SA 4.0",
		link: "https://arxiv.org/abs/2412.09222",
		linkLabel: "View on arXiv",
	},
	{
		title: "Bounding User Contributions for User-Level Differentially Private Mean Estimation",
		authors: "V. Arvind Rameshwar, Anshoo Tandon",
		venue: "February 2025",
		doi: "10.48550/arXiv.2502.04749",
		link: "https://arxiv.org/abs/2502.04749",
		linkLabel: "View on arXiv",
	},
	{
		title: "On the Optimal Number of Grids for Differentially Private Non-Interactive K-Means Clustering",
		authors: "Gokularam Muthukrishnan, Anshoo Tandon",
		venue: "March 2026",
		doi: "10.48550/arXiv.2603.26963",
		link: "https://arxiv.org/abs/2603.26963",
		linkLabel: "View on arXiv",
	},
];

const Publications = () => {
	const navigate = useNavigate();

	return (
		<Box className="publications-page">
			<Box className="publications-header">
				<Button
					variant="outlined"
					startIcon={<ArrowBackIcon />}
					onClick={() => navigate("/")}
				>
					Back
				</Button>
				<Typography variant="h4" className="publications-title">
					Publications
				</Typography>
			</Box>

			<Box className="publications-list">
				{papers.map((paper, index) => (
					<Card key={index} className="publication-card" variant="outlined">
						<CardContent>
							<Box className="publication-card-header">
								<MenuBookIcon className="publication-icon" />
								<Typography variant="h6" className="publication-title">
									{paper.title}
								</Typography>
							</Box>

							<Typography
								variant="body2"
								color="text.secondary"
								className="publication-authors"
							>
								{paper.authors}
							</Typography>

							<Box className="publication-meta">
								{paper.venue && (
									<Typography variant="body2" color="text.secondary">
										{paper.venue}
									</Typography>
								)}
								{paper.doi && (
									<Chip
										label={`DOI: ${paper.doi}`}
										size="small"
										variant="outlined"
										className="publication-chip"
									/>
								)}
								{paper.license && (
									<Chip
										label={paper.license}
										size="small"
										variant="outlined"
										className="publication-chip"
									/>
								)}
							</Box>

							{paper.link && (
								<Button
									variant="contained"
									size="small"
									endIcon={<OpenInNewIcon />}
									href={paper.link}
									target="_blank"
									rel="noopener noreferrer"
									className="publication-link-button"
								>
									{paper.linkLabel || "View Paper"}
								</Button>
							)}
						</CardContent>
					</Card>
				))}
			</Box>
		</Box>
	);
};

export default Publications;
