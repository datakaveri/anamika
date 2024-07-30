import { Button, CardHeader } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "../../../store/counter/counterSlice";

const OptionPage = () => {
	const dispatch = useDispatch();

	// TODO: Change k-anon to other options
	return (
		<>
			<CardHeader title={"Choose an Option"} />
			<div className="buttons">
				<Button
					className="optionButtons"
					onClick={() => dispatch(incrementByAmount(7))}
					variant="contained"
					disableElevation
				>
					Differentially Private Release
				</Button>
				<Button
					className="optionButtons"
					onClick={() => dispatch(incrementByAmount(3))}
					variant="contained"
					disableElevation
				>
					Other Anonymization Options
				</Button>
			</div>
		</>
	);
};

export default OptionPage;
