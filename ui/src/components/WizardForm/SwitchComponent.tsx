import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import OptionPage from "./pages/OptionPage";
import DatasetPicker from "./pages/DatasetPicker";
import Homepage from "./pages/Homepage";
import QueryParameters from "./pages/QueryParameters";
import PrivacyParameters from "./pages/PrivacyParameters";
import DatasetPreview from "./pages/DatasetPreview";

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
			return <DatasetPreview />;
		case 5:
			return <QueryParameters />;
		case 6:
			return <PrivacyParameters />;

		default:
			break;
	}
};

export default SwitchComponent;
