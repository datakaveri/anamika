import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OptionPage from "@/components/pages/OptionPage/OptionPage";
import DatasetPicker from "@/components/pages/DatasetPicker/DatasetPicker";
import Homepage from "@/components/pages/HomePage/Homepage";
import QueryParameters from "@/components/pages/QueryParameters/QueryParameters";
import PrivacyParameters from "@/components/pages/PrivacyParameters/PrivacyParameters";
import InferenceVisualizer from "@/components/pages/InferenceVisualizer";
import KAnonymization from "@/components/pages/KAnonymization/KAnonymization";
import KAnonOption from "@/components/pages/KAnonOption/KAnonOption";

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
			return <KAnonOption />;
		default:
			break;
	}
};

export default SwitchComponent;
