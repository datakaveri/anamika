import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { Suppression } from "./pages/Suppression";
import Pseudonymization from "./pages/Pseudonymization";
import Generalization from "./pages/Generalization";
import DPNoiseAddition from "./pages/DPNoiseAddition";
// import Aggregation from "./pages/Aggregation";
// import DPNoiseAddition from "./pages/DPNoiseAddition";

const SwitchComponent = () => {
	const count = useSelector((state: RootState) => state.counter.value);

	switch (count) {
		case 1:
			return <Suppression />;
		case 2:
			return <Pseudonymization />;
		case 3:
			return <Generalization />;
		case 4:
			return <DPNoiseAddition />;
		// case 5:
		// 	return (
		// 		<>
		// 			<Aggregation />
		// 		</>
		// 	);

		default:
			break;
	}
};

export default SwitchComponent;
