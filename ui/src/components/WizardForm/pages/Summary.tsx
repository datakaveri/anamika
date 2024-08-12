import { Card, CardHeader, Container } from "@mui/material";
import InputValues from "../InputValues/InputValues";

const Summary = ({ values }) => {
	return (
        <>
            <CardHeader title="Summary" />
            <Container fixed sx={{ maxWidth: "80%" }}>
            <Card>
                <InputValues values={values} />
            </Card>
        </Container>
        </>
	);
};

export default Summary;
