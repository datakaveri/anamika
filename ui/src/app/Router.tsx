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
				<Route path="/" element={<FormComponent />} />
				<Route path="/dataset_preview" element={<DatasetPreview />} />
			</Routes>
		</>
	);
};

export default Router;
