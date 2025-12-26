import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OptionPage from "@/components/pages/OptionPage/OptionPage";
import Homepage from "@/components/pages/HomePage/Homepage";
import KAnonymization from "@/components/pages/KAnonymization/KAnonymization";
import KAnonOption from "@/components/pages/KAnonOption/KAnonOption";
import LocalDataSelector from "@/components/pages/LocalDataSelector/LocalDataSelector";
import AttestationStatus from "./AttestationStatus/AttestationStatus";
import LocalFileSelector from "./LocalFileSelector/LocalFileSelector";
import OutputPage from "./OutputPage/outputPage";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);

	switch (count) {
		case 1:
			return <Homepage />;
		case 2:
			return <OptionPage />;
		case 3:
			return <KAnonOption />;
		case 4:
			return <LocalDataSelector />;
		case 5:
			return <KAnonymization />;
		case 6:
			return <AttestationStatus />;
		case 7:
			return <LocalFileSelector />;
		case 8:
			return <OutputPage />;
		default:
			break;
	}
};

export default SwitchComponent;
