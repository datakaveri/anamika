import { Route, Routes } from "react-router-dom";
import { FormComponent } from "../components/WizardForm";
import Navbar from "../components/Navbar/Navbar";

const Router = () => {
	return (
		<>
			<Navbar />
			<Routes>
				{/* TODO: Create a new route and display the dataset on that page */}
				<Route path="/" element={<FormComponent />} />
				<Route path="/file_upload" element={<>this is a new page</>} />
			</Routes>
		</>
	);
};

export default Router;
