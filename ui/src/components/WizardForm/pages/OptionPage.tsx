import { Box, CardHeader } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useContext } from "react";
import { FormControlContext } from "@/components/WizardForm/index";
import CustomButton from "@/components/CustomButton/CustomButton";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import NoAccountsIcon from "@mui/icons-material/NoAccounts";
import optionPagePipelineImage from "@/assets/images/DP_Pipeline.png";

const OptionPage = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);

	// TODO: Change k-anon to other options
	return (
		<>
			<CardHeader title={"Choose an Option"} />
			<div className="buttons" style={{ marginBottom: "90px" }}>
				<CustomButton
					startIcon={<AdminPanelSettingsIcon />}
					className="optionButtons"
					onClick={() => {
						form.change("operations", ["dp"]);
						dispatch(incrementByAmount(3));
					}}
				>
					Differentially Private Release
				</CustomButton>
				<CustomButton
					startIcon={<NoAccountsIcon />}
					className="optionButtons"
					onClick={() => {
						form.change("operations", [
							"suppress",
							"pseudonymize",
							"k_anonymize",
						]);
						dispatch(incrementByAmount(3));
					}}
				>
					K-Anonymized Release
				</CustomButton>
			</div>
			<div
				style={{
					padding: "20px",
				}}
			>
				<Box
					component="img"
					sx={{
						width: "100%",
						height: "auto",
						display: "block",
					}}
					alt="DP_Pipeline Flow"
					src={optionPagePipelineImage}
				/>
			</div>
		</>
	);
};

export default OptionPage;
