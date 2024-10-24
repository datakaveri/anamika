import { Container, Grid, Typography, Paper, Box } from "@mui/material";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch } from "react-redux";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayCircleFilledWhiteIcon from "@mui/icons-material/PlayCircleFilledWhite";
import homepageImage from "@/assets/images/ScreenRecording2024-09-13at3.57.25PM-ezgif.com-video-to-gif-converter.gif";

function Homepage() {
	const dispatch = useDispatch();
	return (
		<Container
			maxWidth={false}
			sx={{
				backgroundColor: "#f5f5f5", // Light gray
				minHeight: "100vh", // Full page height
				padding: 4,
			}}
		>
			<Grid
				container
				spacing={4}
				alignItems="center"
				sx={{ minHeight: "100vh" }}
			>
				{/* Left side: Text content */}
				<Grid item xs={12} md={6}>
					<Box
						sx={{
							textAlign: "center",
							marginTop: "-12%", // Adjust this value to shift the content downwards
						}}
					>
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
							sx={{
								width: "100%",
								height: "auto",
								display: "block",
							}}
							alt="Preview"
							src={homepageImage} // Replace with actual image or video src
						/>
					</Paper>
				</Grid>
			</Grid>
		</Container>
	);
}

export default Homepage;
