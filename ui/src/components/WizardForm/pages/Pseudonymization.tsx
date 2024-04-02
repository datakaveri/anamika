import { useContext } from "react";
import { FormValuesContext } from "..";
import { Select } from "mui-rff";
import { CardHeader, MenuItem } from "@mui/material";

const Pseudonymization = () => {
	const values = useContext(FormValuesContext);

	console.log(values);

	return (
		<>
			<CardHeader title={"Pseudonymization"} />

			<div className="formComponent">
				<Select
					name="pseudonymize"
					label="Select a column"
					formControlProps={{ margin: "normal" }}
				>
					{/* {values.suppress
						? suppressionDropdownOptions
								.filter((el) => !values.suppress.includes(el))
								.map((el, index) => (
									<MenuItem value={el} key={index}>
										{el}
									</MenuItem>
								))
						: suppressionDropdownOptions.map((el, index) => (
								<MenuItem value={el} key={index}>
									{el}
								</MenuItem>
						  ))} */}
					<MenuItem value={"Name"} key={1}>
						Name
					</MenuItem>
				</Select>
			</div>
		</>
	);
};

export default Pseudonymization;
