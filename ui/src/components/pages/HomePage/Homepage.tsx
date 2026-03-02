import { Container, Typography, Box } from "@mui/material";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useDispatch } from "react-redux";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayCircleFilledWhiteIcon from "@mui/icons-material/PlayCircleFilledWhite";
import homepageImage from "@/assets/images/logo.png";
import "./styles.scss";

function Homepage() {
	const dispatch = useDispatch();
	return (
		<Container
			maxWidth={false}
			className="homepage-container"
			data-testid="homepage-container"
		>
			<Box className="homepage-content" data-testid="text-content">
				<Box className="logo-wrap">
					<Box
						component="img"
						className="spider-logo"
						alt="SPIDEr Logo"
						src={homepageImage}
					/>
				</Box>
				<Typography
					variant="h4"
					component="h1"
					gutterBottom
					sx={{ mb: 3 }}
				>
					Try out the SPIDEr
				</Typography>
				<Typography variant="body1" paragraph sx={{ mb: 3 }}>
					Explore the customizable de-identification pipeline using
					Privacy Enhancing Frameworks such as Differential Privacy,
					K-Anonymization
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
		</Container>
	);
}

export default Homepage;
