import { CardHeader, MenuItem } from "@mui/material";
import { Select } from "mui-rff";
import axios from "axios"; 

const DatasetPicker = () => {
	// TODO: Change k-anon to other options
	const [datasets, setDatasets] = useState([]);
	const [error, setError] = useState(null);

	useEffect(() => {
		const fetchDatasets = async () => {
			try {
				// Replace with your API endpoint and handle authentication
				const response = await axios.get("https://authenclave.iudx.io/diffpriv_resource_server/uploads", {
					headers: {
						"Authorization": "Bearer your-token" // Replace with your authentication method
					}
				});
				setDatasets(response.data.files); // Adjust based on your API response
			} catch (err) {
				setError(err.message);
			}
		};

		fetchDatasets();
	}, []);


	return (
		<>
			<CardHeader title={"Select a dataset"} />
			<div className="formComponent">
				<Select
					required={true}
					label="Select a dataset"
					name="data_type"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value="spatioTemporal" key={1}>
						Spatio-temporal
					</MenuItem>
					<MenuItem value="medical" key={2}>
						Medical
					</MenuItem>
				</Select>
			</div>
		</>
	);
};

export default DatasetPicker;
