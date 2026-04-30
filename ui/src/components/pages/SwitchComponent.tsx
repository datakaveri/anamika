import { useContext } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OptionPage from "@/components/pages/OptionPage/OptionPage";
import Homepage from "@/components/pages/HomePage/Homepage";
import KAnonymization from "@/components/pages/KAnonymization/KAnonymization";
import KAnonOption from "@/components/pages/KAnonOption/KAnonOption";
import LocalDataSelector from "@/components/pages/LocalDataSelector/LocalDataSelector";
import BlobUrlsStep from "@/components/pages/BlobUrlsStep/BlobUrlsStep";
import AttestationStatus from "./AttestationStatus/AttestationStatus";
import LocalFileSelector from "./LocalFileSelector/LocalFileSelector";
import OutputPage from "./OutputPage/outputPage";
import DPLevelSelector from "./DifferentialPrivacy/DPLevelSelector";
import DPConfiguration from "./DifferentialPrivacy/DPConfiguration";
import { FormValuesContext } from "@/components/pages";
import SettingsPage from "./SettingsPage/SettingsPage";
import RunHistoryPage from "./RunHistoryPage/RunHistoryPage";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const values = useContext(FormValuesContext);
	const isDPFlow = values?.operations?.includes("dp");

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
			return <BlobUrlsStep />;
		case 6:
			return isDPFlow ? <DPLevelSelector /> : <KAnonymization />;
		case 7:
			return isDPFlow ? <DPConfiguration /> : <AttestationStatus />;
		case 8:
			return isDPFlow ? <AttestationStatus /> : <LocalFileSelector />;
		case 9:
			return isDPFlow ? <LocalFileSelector /> : <OutputPage />;
		case 10:
			return isDPFlow ? <OutputPage /> : null;
		case 11:
			return <SettingsPage />;
		case 12:
			return <RunHistoryPage />;
		case 13:
			return <OutputPage />;
		default:
			break;
	}
};

export default SwitchComponent;
