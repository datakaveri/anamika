import { Suppression } from "./Suppression";
import Pseudonymization from "./Pseudonymization";
import Generalization from "./Generalization";
import Summary from "./Summary";
import { CardHeader } from "@mui/material";


const KAnonymization = () => {
    return (
        <>
            <CardHeader title={"K-Anonymization"} />
            <br />
            <Suppression />
            <Pseudonymization />
            <Generalization />
        </>

    )
}

export default KAnonymization;