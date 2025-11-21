import { Suppression } from "./Suppression/Suppression";
import Pseudonymization from "./Psuedonymization/Pseudonymization";
import Encryption from "./Encryption/Encryption";
import { CardHeader } from "@mui/material";
import { FormValuesContext } from "@/components/pages";
import { useContext } from "react";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";

const KAnonymization = () => {
	const values = useContext(FormValuesContext);

	const isSKALDSelected = values.operations?.includes("SKALD");
	const isARXSelected = values.operations?.includes("k_anonymize");

	return (
		<>
			<CardHeader title={"K-Anonymization"} />

			<br />

			{/* Suppression */}
			{values.operations?.includes("suppress") && <Suppression />}

			{/* Pseudonymization */}
			{values.operations?.includes("pseudonymize") && (
				<Pseudonymization />
			)}

			{/* Encryption */}
			{values.operations?.includes("encrypt") && <Encryption />}

			{/* ARX - K-Anonymization with Generalization */}
			{isARXSelected && <ARX />}

			{/* SKALD - K-Anonymization with Chunking */}
			{isSKALDSelected && <SKALD />}

			<Summary />
		</>
	);
};

export default KAnonymization;
