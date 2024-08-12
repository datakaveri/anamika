import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";
import Homepage from "./pages/Homepage";
import QueryParameters from "./pages/QueryParameters";
import PrivacyParameters from "./pages/PrivacyParameters";
import DatasetPreview from "./pages/DatasetPreview";
import Summary from "./pages/Summary";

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
			return <DatasetPreview />;
		case 5:
			return <QueryParameters />;
		case 6:
			return <PrivacyParameters />;
		case 7:
			return <Summary values={values} />;
		default:
			break;
	}
};

export default SwitchComponent;
