import { useState } from "react";
import Snackbar from '@mui/material/Snackbar';
import Alert, { AlertColor } from '@mui/material/Alert';


const FileUpload = () => {
	const [file, setFile] = useState();
	const [snackbarOpen, setSnackbarOpen] = useState(false);
	const [snackbarMessage, setSnackbarMessage] = useState("");
	const [severity, setSeverity] = useState<AlertColor>("error");


	let fileReader: FileReader;

	const handleFileRead = (file, fileReader) => {
		const content = fileReader.result;
		const fileName = file.name;
		const fileExtension = fileName.split('.').pop();

		if (fileExtension !== 'csv' && fileExtension !== 'json' && fileExtension !== 'pqt' && fileExtension !== 'parquet' ){
			console.log("File type not supported. Please upload a file with a .csv, .json, .pqt, or .parquet extension.");
			setSnackbarMessage("File type not supported. Please upload a file with a .csv, .json, .pqt, or .parquet extension.");
			setSeverity('error');
			setSnackbarOpen(true);

		}
		else{
			setSnackbarMessage("File successfully uploaded!");
			setSeverity('success');
			setSnackbarOpen(true);
			console.log(content);
		};
	}

	function handleChange(event) {
		const selectedFile = event.target.files[0];
		setFile(selectedFile);

		fileReader = new FileReader();
		if (fileReader.LOADING) {
			console.log("loading");
		}
		if (fileReader.DONE) {
			console.log("done");
		}
		fileReader.onload = () => handleFileRead(selectedFile, fileReader);
		fileReader.readAsText(event.target.files[0]);
	}

	function handleSubmit(event) {
		event.preventDefault();
		if (!file) {
			setSnackbarMessage("Please select a file.");
			setSeverity('error')
			setSnackbarOpen(true);
			return;
		}
		const formData = new FormData();
		formData.append("file", file);
		formData.append("fileName", file.name);
	}

	const handleSnackbarClose = () => {
		setSnackbarOpen(false);
	};


	return (
		<div className="App">
			<form onSubmit={handleSubmit}>
				<h4>File Upload (only CSV/JSON/Parquet files)</h4>
				<input type="file" accept=".csv,.json, .pqt, .parquet" onChange={handleChange} />
				<button type="submit">Upload</button>
			</form>
			<Snackbar open={snackbarOpen} anchorOrigin={{ vertical: 'top', horizontal: 'center' }} onClose={handleSnackbarClose} >
				
				<Alert onClose={handleSnackbarClose} variant="filled" severity={severity as AlertColor}>
					{snackbarMessage}
				</Alert>
			</Snackbar>

		</div>
	);
};

export default FileUpload;
