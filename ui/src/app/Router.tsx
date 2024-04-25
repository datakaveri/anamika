import { Route, Routes } from "react-router-dom";
import { FormComponent } from "../components/WizardForm";
import Navbar from "../components/Navbar/Navbar";
import DatasetPreview from "../pages/DatasetPreview";
import FileUpload from "../pages/FileUpload";

const Router = () => {
	return (
		<>
			<Navbar />
			<Routes>
				<Route path="/" element={<DatasetPreview />} />
				<Route path="/form" element={<FormComponent />} />
				<Route path="/file_upload" element={<FileUpload />} />
			</Routes>
		</>
	);
};

export default Router;
