import { useState } from "react";

const FileUpload = () => {
	const [file, setFile] = useState();

	let fileReader: FileReader;

	const handleFileRead = (file) => {
		const content = fileReader.result;
		console.log(content);
	};

	function handleChange(event) {
		setFile(event.target.files[0]);

		fileReader = new FileReader();
		if (fileReader.LOADING) {
			console.log("loading");
		}
		if (fileReader.DONE) {
			console.log("done");
		}
		fileReader.onload = handleFileRead;
		fileReader.readAsText(event.target.files[0]);
	}

	function handleSubmit(event) {
		event.preventDefault();
		const formData = new FormData();
		formData.append("file", file);
		formData.append("fileName", file.name);
	}

	return (
		<div className="App">
			<form onSubmit={handleSubmit}>
				<h1>React File Upload</h1>
				<input type="file" onChange={handleChange} />
				<button type="submit">Upload</button>
			</form>
		</div>
	);
};

export default FileUpload;
