import { Typography } from "@mui/material";

interface Props {
	message: string;
}

const ErrorComponent = ({ message }: Props) => {
	return (
		<div>
			<Typography variant="h6">Error</Typography>
			<Typography variant="body1">{message}</Typography>
		</div>
	);
};

export default ErrorComponent;
