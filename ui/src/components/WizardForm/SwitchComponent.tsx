import { useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { Suppression } from "./pages/Suppression";
import Pseudonymization from "./pages/Pseudonymization";
import Generalization from "./pages/Generalization";
import Aggregation from "./pages/Aggregation";
import QueryBuilding from "./pages/QueryBuilding";
import DPNoiseAddition from "./pages/DPNoiseAddition";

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
			return <Aggregation />;
		case 5:
			return <QueryBuilding />;
		case 6:
			return <DPNoiseAddition />;
		default:
			break;
	}
};

export default SwitchComponent;
