import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";
import Homepage from "./pages/Homepage";
import QueryParameters from "./pages/QueryParameters";
import PrivacyParameters from "./pages/PrivacyParameters";
import Summary from "./pages/Summary";
import InferenceVisualizer from "./pages/InferenceVisualizer";
import { Suppression } from "./pages/Suppression";
import Pseudonymization from "./pages/Pseudonymization";
import Generalization from "./pages/Generalization";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);

	switch (count) {
		case 1:
			return <Homepage />;
		case 2:
			return <OptionPage />;
		case 3:
			return <DatasetPicker />;
		case 4:
			return <QueryParameters />;
		case 5:
			return <PrivacyParameters />;
		case 6:
			return <Suppression />
		case 7:
			return <Pseudonymization />
		case 8:
			return <Generalization />
		case 9:
			return <InferenceVisualizer />;
		default:
			break;
	}
};

export default SwitchComponent;
