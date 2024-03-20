import { Route, Routes } from "react-router-dom";
import { FormComponent } from "../components/WizardForm";

const Router = () => {
	return (
		<>
			<Routes>
				<Route path="/" element={<FormComponent />} />
				<Route path="/file_upload" element={<>this is a new page</>} />
			</Routes>
		</>
	);
};

export default Router;
