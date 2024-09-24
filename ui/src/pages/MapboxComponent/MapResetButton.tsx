import { IconButton } from "@mui/material";
import { MouseEventHandler } from "react";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import "./styles.scss";

interface Props {
	onReset: MouseEventHandler<HTMLButtonElement> | undefined;
}
const MapResetButton = ({ onReset }: Props) => {
	return (
		<div>
			<IconButton
				className="MapResetButton"
				onClick={onReset}
				color="inherit"
			>
				<RestartAltIcon className="MapResetIcon" />
			</IconButton>
		</div>
	);
};

export default MapResetButton;
