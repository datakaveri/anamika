import { Suppression } from "./Suppression/Suppression";
import Pseudonymization from "./Psuedonymization/Pseudonymization";
import Encryption from "./Encryption/Encryption";
import HashingWithoutSalt from "./HashingWithoutSalt/HashingWithoutSalt";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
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

			{values.operations?.includes("pseudonymize") && (
				<Pseudonymization />
			)}

			{values.operations?.includes("encrypt") && <Encryption />}

			{values.operations?.includes("hashing_without_salt") && (
				<HashingWithoutSalt />
			)}

			{values.operations?.includes("hashing_with_salt") && (
				<HashingWithSalt />
			)}

			{values.operations?.includes("masking") && <Masking />}

			{isARXSelected && <ARX />}

			{isSKALDSelected && <SKALD />}

			<Summary />
		</>
	);
};

export default KAnonymization;
