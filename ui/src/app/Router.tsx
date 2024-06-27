import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/WizardForm";
import Navbar from "@/components/Navbar/Navbar";
import MapboxComponent from "@/pages/MapboxComponent";

const Router = () => {
	return (
		<>
			<Navbar />
			<Routes>
				<Route path="/" element={<FormComponent />} />
				<Route path="/form" element={<FormComponent />} />
				<Route path="/mapbox" element={<MapboxComponent />} />
			</Routes>
		</>
	);
};

export default Router;
