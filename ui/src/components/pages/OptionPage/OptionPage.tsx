import { Box } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useContext } from "react";
import { FormControlContext } from "@/components/pages";
import OptionChoiceSection from "./OptionChoiceSection";
import { pageContainerSx } from "./optionPage.styles";

const OptionPage = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);

	return (
		<Box
			sx={{
				...pageContainerSx,
				position: "relative",
			}}
		>
			{/* The moving graph background is now rendered once, in the shared
			    wizard shell (components/pages/index.tsx), so every step gets it
			    instead of just this page. */}
			<OptionChoiceSection
				onAnonymisation={() => {
					form.change("operations", []);
					dispatch(incrementByAmount(4));
				}}
				onDifferentialPrivacy={() => {
					form.change("operations", ["dp"]);
					dispatch(incrementByAmount(4));
				}}
			/>
		</Box>
	);
};

export default OptionPage;
