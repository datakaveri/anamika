import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { Suppression } from "./pages/Suppression";
import Pseudonymization from "./pages/Pseudonymization";
import Generalization from "./pages/Generalization";
import DPNoiseAddition from "./pages/DPNoiseAddition";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";
import SpatioGeneralization from "./pages/SpatioGeneralization";
import TemporalGeneralization from "./pages/TemporalGeneralization";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);

	switch (count) {
		case 1:
			return <DatasetPicker />;
		case 2:
			return <OptionPage />;
		case 3:
			return <Suppression />;
		case 4:
			return <Pseudonymization />;
		case 5:
			return <Generalization />;
		case 6:
			return <SpatioGeneralization />;
		case 7:
			return <TemporalGeneralization />;
		case 8:
			return <DPNoiseAddition />;
		
		
		default:
			break;
	}
};

export default SwitchComponent;
