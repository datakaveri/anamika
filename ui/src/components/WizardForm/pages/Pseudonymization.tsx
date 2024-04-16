import { Select } from "mui-rff";
import { CardHeader, Chip, MenuItem } from "@mui/material";
import { FormValuesContext } from "..";
import { useContext } from "react";
import { suppressionDropdownOptions } from "../../../constants/dropdownOptions";
import Box from "@mui/material/Box";

const Pseudonymization = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title={"Pseudonymization"} />

			<div className="formComponent">
				<Select
					multiple
					name="pseudonymize"
					label="Select a column"
					formControlProps={{ margin: "normal" }}
					renderValue={(selected) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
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
						  ))}
					<MenuItem value={"Name"} key={1}>
						Name
					</MenuItem> */}
					<MenuItem value={"Name"} key={1}>
						Name
					</MenuItem>
					<MenuItem value={"Patient ID"} key={2}>
						Patient ID
					</MenuItem>
				</Select>
			</div>
		</>
	);
};

export default Pseudonymization;
