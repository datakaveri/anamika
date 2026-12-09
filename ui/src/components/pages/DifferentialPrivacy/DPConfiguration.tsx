import { CardHeader } from "@mui/material";
import DPForm from "./DPForm";
import Summary from "@/components/pages/Summary/Summary";
import "../styles.scss";

const DPConfiguration = () => {
	return (
		<>
			<CardHeader title="Differential Privacy" />
			<DPForm />
			<Summary />
		</>
	);
};

export default DPConfiguration;
