import { Container, Grid, Typography, Paper, Box } from "@mui/material";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch } from "react-redux";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayCircleFilledWhiteIcon from "@mui/icons-material/PlayCircleFilledWhite";
import homepageImage from "@/assets/images/ScreenRecording2024-09-13at3.57.25PM-ezgif.com-video-to-gif-converter.gif";
import "./styles.scss";

function Homepage() {
	const dispatch = useDispatch();
	return (
		<Container
			maxWidth={false}
			className="homepage-container"
			data-testid="homepage-container"
		>
			<Grid
				container
				spacing={4}
				alignItems="center"
				className="homepage-grid"
				data-testid="grid-item"
			>
				{/* Left side: Text content */}
				<Grid item xs={12} md={6}>
					<Box className="text-content" data-testid="text-content">
						<Typography
							variant="h4"
							component="h1"
							gutterBottom
							sx={{ mb: 3 }}
						>
							Try out the Secure De-Identification Pipeline
						</Typography>
						<Typography variant="body1" paragraph sx={{ mb: 3 }}>
							Explore the customizable de-identification pipeline
							using Privacy Enhancing Frameworks such as
							Differential Privacy, K-Anonymization
						</Typography>
						<CustomButton
							data-testid="homepage-start-button"
							endIcon={<PlayCircleFilledWhiteIcon />}
							onClick={() => {
								dispatch(incrementByAmount(2));
							}}
						>
							Start
						</CustomButton>
					</Box>
				</Grid>

				{/* Right side: Image or video */}
				<Grid item xs={12} md={6}>
					<Paper elevation={3}>
						<Box
							component="img"
							className="preview-image"
							alt="Preview"
							src={homepageImage}
						/>
					</Paper>
				</Grid>
			</Grid>
		</Container>
	);
}

export default Homepage;
