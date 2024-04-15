import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { useContext } from "react";
import { DialogComponentContext } from "..";
import { DataTable } from "../../DataTable/DataTable";
import {
	getPipelineResponse,
	getPipelineStatus,
} from "../../../store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import TimeSliderComponent from "../../TimeSliderComponent/TimeSliderComponent";
import EChartComponentUpdated from "../../EChart/EChartComponentUpdated";
import KAnonmymisedEChart from "../../EChart/KAnonmymisedEChart";

interface Props {
	setOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export const DialogComponent = ({ setOpen }: Props) => {
	const open: boolean = useContext(DialogComponentContext);

	const pipelineResponse = useSelector(getPipelineResponse);
	const pipelineResponseStatus = useSelector(getPipelineStatus);

	const theme = useTheme();
	const fullScreen = useMediaQuery(theme.breakpoints.down("md"));

	const handleClose = () => {
		setOpen(false);
	};

	return (
		<Dialog
			fullScreen={fullScreen}
			fullWidth
			maxWidth="md"
			open={open}
			onClose={handleClose}
			aria-labelledby="alert-dialog-title"
			aria-describedby="alert-dialog-description"
		>
			<DialogTitle id="alert-dialog-title">Output</DialogTitle>
			<DialogContent>
				{pipelineResponseStatus === "succeeded" ? (
					pipelineResponse.type === "other" ? (
						<>
							<DataTable />
							{pipelineResponse.users_per_bin ? (
								<KAnonmymisedEChart />
							) : null}
						</>
					) : (
						<>
							<EChartComponentUpdated />
							<TimeSliderComponent />
						</>
					)
				) : null}
			</DialogContent>
			<DialogActions>
				<Button onClick={handleClose}>Close</Button>
			</DialogActions>
		</Dialog>
	);
};
