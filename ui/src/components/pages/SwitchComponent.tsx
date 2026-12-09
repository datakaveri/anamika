import { lazy, Suspense, useContext } from "react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OptionPage from "@/components/pages/OptionPage/OptionPage";
import Homepage from "@/components/pages/HomePage/Homepage";
import KAnonymization from "@/components/pages/KAnonymization/KAnonymization";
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
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { getLocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import { wizardUsesAo } from "@/anamika/wizard/wizardJob";
import { ANAMIKA_AO_URL } from "@/environments/environments";
// Loaded only when the AO path is actually taken, so a build without it carries none of it at runtime.
const AnamikaRunStep = lazy(() => import("@/anamika/wizard/AnamikaRunStep"));

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);
	const values = useContext(FormValuesContext);
	const isDPFlow = values?.operations?.includes("dp");
	// The AO path replaces the verify-and-upload steps for an application switched on
	// in this build, when the data is a local file or folder. With the AO env unset
	// this is always false and the wizard is exactly as it was.
	//
	// Selected as a boolean, and only on the two steps that can show it: this component
	// must not re-render on every formValues change. Summary (inside the Configure step)
	// dispatches a new formValues object on each of its renders, so subscribing to the
	// object itself re-rendered Summary, which dispatched again: React error #185.
	const aoRun = useSelector((state: RootState) =>
		ANAMIKA_AO_URL !== "" &&
		(count === 7 || count === 8) &&
		wizardUsesAo(
			{ values, formValues: getFormValues(state), format: getLocalDatasetFormat(state) },
			Boolean(localFileRef.file || localFileRef.bundle),
		),
	);
	const verifyAndRun = aoRun ? <Suspense fallback={null}><AnamikaRunStep /></Suspense> : <AttestationStatus />;

	switch (count) {
		case 1:
			return <Homepage />;
		case 2:
			return <OptionPage />;
		case 3:
			return <LocalDataSelector />;
		case 4:
			return <LocalDataSelector />;
		case 5:
			return <BlobUrlsStep />;
		case 6:
			return isDPFlow ? <DPLevelSelector /> : <KAnonymization />;
		case 7:
			return isDPFlow ? <DPConfiguration /> : verifyAndRun;
		case 8:
			return isDPFlow ? verifyAndRun : <LocalFileSelector />;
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
