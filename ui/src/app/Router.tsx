import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/WizardForm";
import Navbar from "@/components/Navbar/Navbar";
import MapboxComponent from "@/pages/MapboxComponent";
import InferenceVisualizer from "@/pages/InferenceVisualizer";

const Router = () => {
	return (
		<>
			<Navbar />
			<Routes>
				<Route path="/" element={<FormComponent />} />
				<Route path="/form" element={<FormComponent />} />
				<Route path="/mapbox" element={<MapboxComponent />} />

				<Route
					path="/inference_visualizer"
					element={<InferenceVisualizer />}
				/>
			</Routes>
		</>
	);
};

export default Router;
