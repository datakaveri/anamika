import { IconButton, Tooltip } from "@mui/material";
import { ReactNode } from "react";
import InfoIcon from "@mui/icons-material/Info";
import "./styles.scss";

interface Props {
	children: ReactNode;
	tooltipText: string;
	label?: string;
}

const InfoIconContainer = ({ children, tooltipText, label }: Props) => {
	const icon = (
		<Tooltip placement="top-end" title={tooltipText}>
			<IconButton size="small" className="infoIconButton">
				<InfoIcon fontSize="small" />
			</IconButton>
		</Tooltip>
	);

	if (label) {
		return (
			<div className="infoIconContainer infoIconContainer--stacked">
				<div className="infoIconLabelRow">
					<span className="infoIconLabel">{label}</span>
					{icon}
				</div>
				{children}
			</div>
		);
	}

	return (
		<div className="infoIconContainer">
			{children}
			{icon}
		</div>
	);
};

export default InfoIconContainer;
