import { useState } from "react";
import { useDispatch, useSelector } from "react-redux"
import SnackbarComponent from "../../components/Snackbar/SnackbarComponent";
import { setSnackbarOpen, setSnackbarMessage, setSnackbarSeverity } from "../../store/snackbar/snackbarSlice";
 

const FileUpload = () => {
	const [file, setFile] = useState();
	const dispatch = useDispatch();

	let fileReader: FileReader;

	const handleFileRead = (file, fileReader) => {
		const content = fileReader.result;
		const fileName = file.name;
		const fileExtension = fileName.split('.').pop();

		if (fileExtension !== 'csv' && fileExtension !== 'json' && fileExtension !== 'pqt' && fileExtension !== 'parquet' ){
			console.log("File type not supported. Please upload a file with a .csv, .json, .pqt, or .parquet extension.");
			dispatch(setSnackbarMessage('File type not supported. Please upload a file with a .csv, .json, .pqt, or .parquet extension.'));
			dispatch(setSnackbarSeverity('error'));
			dispatch(setSnackbarOpen(true));
		}
		else{
			dispatch(setSnackbarMessage('File successfully uploaded!'));
      		dispatch(setSnackbarSeverity('success'));
      		dispatch(setSnackbarOpen(true));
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
			dispatch(setSnackbarMessage("Please select a file."));
			dispatch(setSnackbarSeverity('error'));
			dispatch(setSnackbarOpen(true));
			return;
		}
		const formData = new FormData();
		formData.append("file", file);
		formData.append("fileName", file.name);
	}

	return (
		<div className="App">
			<form onSubmit={handleSubmit}>
				<h4>File Upload (only CSV/JSON/Parquet files)</h4>
				<input type="file" accept=".csv,.json, .pqt, .parquet" onChange={handleChange} />
				<button type="submit">Upload</button>
			</form>
			<SnackbarComponent />

		</div>
	);
};

export default FileUpload;
