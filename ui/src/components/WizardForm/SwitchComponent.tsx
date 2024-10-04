import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";
import Homepage from "./pages/Homepage";
import QueryParameters from "./pages/QueryParameters";
import PrivacyParameters from "./pages/PrivacyParameters";
import InferenceVisualizer from "./pages/InferenceVisualizer";
import KAnonymization from "./pages/KAnonymization";
import EChartComponentUpdated from "@/components/EChart/EChartComponentUpdated";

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
			return <KAnonymization />;
		case 7:
			return <InferenceVisualizer />;
		case 8:
			return <EChartComponentUpdated />;
		default:
			break;
	}
};

export default SwitchComponent;
