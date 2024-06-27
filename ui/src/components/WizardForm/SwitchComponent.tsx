import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { Suppression } from "./pages/Suppression";
import Pseudonymization from "./pages/Pseudonymization";
import Generalization from "./pages/Generalization";
import DPNoiseAddition from "./pages/DPNoiseAddition";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);

	switch (count) {
		// TODO: Page 1 will be the options page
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
			return <DPNoiseAddition />;
		default:
			break;
	}
};

export default SwitchComponent;
