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
import Homepage from "./pages/Homepage";
import QueryParameters from "./pages/QueryParameters";
import PrivacyParameters from "./pages/PrivacyParameters";
import Summary from "./pages/Summary";
import InputValues from "./InputValues/InputValues";

const SwitchComponent = ({ values }) => {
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
			return <Summary values={values} />;
		default:
			break;
	}
};

export default SwitchComponent;
