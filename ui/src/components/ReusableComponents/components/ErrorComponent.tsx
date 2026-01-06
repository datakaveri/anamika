import { Typography } from "@mui/material";
import ErrorImage from "@/assets/images/Error.png";
import "./styles.scss";
interface Props {
	message: string;
}

const ErrorComponent = ({ message }: Props) => {
	return (
		<div className="error-container">
			<img
				src={ErrorImage}
				alt="Error"
				className="error-image"
			/>
			<Typography variant="body1" className="error-message">
				{message}
			</Typography>
		</div>
	);
};

export default ErrorComponent;
