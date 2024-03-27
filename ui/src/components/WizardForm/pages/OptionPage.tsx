import { Button, CardHeader } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "../../../store/counter/counterSlice";

const OptionPage = () => {
	const dispatch = useDispatch();

	return (
		<>
			<CardHeader title={"Choose an Option"} />
			<div className="buttons">
				<Button
					className="optionButtons"
					onClick={() => dispatch(incrementByAmount(4))}
					variant="contained"
					disableElevation
				>
					Generalize
				</Button>
				<Button
					className="optionButtons"
					onClick={() => dispatch(incrementByAmount(5))}
					variant="contained"
					disableElevation
				>
					DP - Noise Addition
				</Button>
			</div>
		</>
	);
};

export default OptionPage;
