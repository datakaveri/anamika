import { Box } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useContext, useEffect, useMemo, useState } from "react";
import { FormControlContext } from "@/components/pages";
import OptionChoiceSection from "./OptionChoiceSection";
import OptionArchitectureSection from "./OptionArchitectureSection";
import OptionInfoPopup from "./OptionInfoPopup";
import { samples } from "./optionPage.constants";
import { pageContainerSx } from "./optionPage.styles";
import ParticleNetwork from "@/components/ReusableComponents/ParticleNetwork/ParticleNetwork";

const OptionPage = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const [selectedBlock, setSelectedBlock] = useState("aggregation");
	const [popupOpen, setPopupOpen] = useState(false);
	const [popupPos, setPopupPos] = useState({ top: 24, left: 24 });

	const currentSample = useMemo(
		() => samples[selectedBlock] || samples.aggregation,
		[selectedBlock],
	);

	const handleBlockClick = (id: string, event?: { currentTarget: Element }) => {
		setSelectedBlock(id);
		if (event?.currentTarget) {
			const rect = event.currentTarget.getBoundingClientRect();
			const popupWidth = 420;
			const margin = 12;
			const leftCandidate = rect.right + margin;
			const maxLeft = window.innerWidth - popupWidth - 12;
			const left = Math.max(12, Math.min(leftCandidate, maxLeft));
			const top = Math.max(12, Math.min(rect.top, window.innerHeight - 220));
			setPopupPos({ top, left });
		}
		setPopupOpen(true);
	};

	useEffect(() => {
		if (!popupOpen) return;
		const timer = window.setTimeout(() => setPopupOpen(false), 1800);
		return () => window.clearTimeout(timer);
	}, [popupOpen, selectedBlock]);

	return (
		<Box sx={{ ...pageContainerSx, position: "relative", overflow: "hidden" }}>
			<ParticleNetwork />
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

			<OptionArchitectureSection
				selectedBlock={selectedBlock}
				onBlockClick={handleBlockClick}
			/>

			<OptionInfoPopup
				open={popupOpen}
				position={popupPos}
				title={currentSample.title}
				content={currentSample.content}
			/>
		</Box>
	);
};

export default OptionPage;

