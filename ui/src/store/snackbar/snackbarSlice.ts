import { AlertColor } from "@mui/material/Alert";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";

interface SnackbarState {
	open: boolean;
	message: string;
	severity: AlertColor;
}

const initialState: SnackbarState = {
	open: false,
	message: "",
	severity: "error",
};

const snackbarSlice = createSlice({
	name: "snackbar",
	initialState,
	reducers: {
		setSnackbarOpen: (state, action: PayloadAction<boolean>) => {
			state.open = action.payload;
		},
		setSnackbarMessage: (state, action: PayloadAction<string>) => {
			state.message = action.payload;
		},
		setSnackbarSeverity: (state, action: PayloadAction<AlertColor>) => {
			state.severity = action.payload;
		},
	},
});

export const { setSnackbarOpen, setSnackbarMessage, setSnackbarSeverity } =
	snackbarSlice.actions;

export default snackbarSlice.reducer;
