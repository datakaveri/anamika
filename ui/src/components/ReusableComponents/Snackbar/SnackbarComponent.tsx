import React from "react";
import Snackbar from "@mui/material/Snackbar";
import Alert, { AlertColor } from "@mui/material/Alert";
import { useSelector, useDispatch } from "react-redux";
import { RootState } from "@/store/store";
import { setSnackbarOpen } from "@/store/snackbar/snackbarSlice";

const SnackbarComponent: React.FC = () => {
	const { open, message, severity } = useSelector(
		(state: RootState) => state.snackbar,
	);
	const dispatch = useDispatch();

	const handleClose = () => {
		dispatch(setSnackbarOpen(false));
	};

	return (
		<Snackbar
			open={open}
			anchorOrigin={{ vertical: "top", horizontal: "center" }}
			onClose={handleClose}
		>
			<Alert
				onClose={handleClose}
				variant="filled"
				severity={severity as AlertColor}
			>
				{message}
			</Alert>
		</Snackbar>
	);
};

export default SnackbarComponent;
