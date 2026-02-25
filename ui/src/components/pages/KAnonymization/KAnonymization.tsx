import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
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
			{values.operations?.includes("suppress") && <Suppression />}

			{values.operations?.includes("encrypt") && <Encryption />}

			{values.operations?.includes("hashing_with_salt") && (
				<HashingWithSalt />
			)}

			{values.operations?.includes("masking") && <Masking />}

			{values.operations?.includes("tokenization") && <Tokenization />}

			{values.operations?.includes("charcloak") && <Charcloak />}

			{isARXSelected && <ARX />}

			{isSKALDSelected && <SKALD />}

			<Summary />
		</>
	);
};

export default KAnonymization;
