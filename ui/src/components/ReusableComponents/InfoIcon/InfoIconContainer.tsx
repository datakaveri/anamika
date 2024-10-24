import { IconButton, Tooltip } from "@mui/material";
import { ReactNode } from "react";
import InfoIcon from "@mui/icons-material/Info";
import "./styles.scss";

interface Props {
	children: ReactNode;
	tooltipText: string;
}

const InfoIconContainer = ({ children, tooltipText }: Props) => {
	return (
		<div className="infoIconContainer">
			{children}
			<Tooltip placement="top-end" title={tooltipText}>
				<IconButton>
					<InfoIcon />
				</IconButton>
			</Tooltip>
		</div>
	);
};

export default InfoIconContainer;
