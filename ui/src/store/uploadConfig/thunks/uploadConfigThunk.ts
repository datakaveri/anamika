import {
	auth_enclave_auth,
	auth_enclave_url,
} from "@/environments/environments";
import axios from "axios";

const form = new FormData();
form.append("file", "/home/amarthya/IUDX/DP/testConfigs/demo.json");

const options = {
	method: "POST",
	url: auth_enclave_url,
	headers: {
		Authorization: auth_enclave_auth,
		"content-type":
			"multipart/form-data; boundary=---011000010111000001101001",
	},
	data: "[form]",
};

axios
	.request(options)
	.then(function (response) {
		console.log(response);
	})
	.catch(function (error) {
		console.error(error);
	});
