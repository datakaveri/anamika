import { Button, CardHeader } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "../../../store/counter/counterSlice";
import { useContext } from "react";
import { FormValuesContext } from "..";

const OptionPage = () => {
	const dispatch = useDispatch();
	const values = useContext(FormValuesContext);

	/*const handleDifferentiallyPrivateRelease = () => {
		if (values.data_type === "medical") {
			dispatch(incrementByAmount(8));
		} else if (values.data_type === "spatioTemporal") {
			dispatch(incrementByAmount(6));
		}
	};*/

	return (
		<>
			<CardHeader title={"Choose an Option"} />
			<div className="buttons">
				<Button
					className="optionButtons"
					onClick={() => {
						dispatch(incrementByAmount(3));
					}}
					variant="contained"
					disableElevation
				>
					Differentially Private Release
				</Button>
				<Button
					className="optionButtons"
					onClick={() => {
						dispatch(incrementByAmount(3));
					}}
					variant="contained"
					disableElevation
				>
					K-Anonymized Release
				</Button>
			</div>
		</>
	);
};

export default OptionPage;
