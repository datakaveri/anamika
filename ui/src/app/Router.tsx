import { Route, Routes } from "react-router-dom";
import { FormComponent } from "../components/WizardForm";
import Navbar from "../components/Navbar/Navbar";
import DatasetPreview from "../pages/DatasetPreview";

const Router = () => {
	return (
		<>
			<Navbar />
			<Routes>
				{/* TODO: Create a new route and display the dataset on that page */}
				<Route path="/" element={<DatasetPreview />} />
				<Route path="/form" element={<FormComponent />} />
			</Routes>
		</>
	);
};

export default Router;
