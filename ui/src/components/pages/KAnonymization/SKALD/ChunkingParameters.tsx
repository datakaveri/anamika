import { Checkboxes, TextField } from "mui-rff";
import { Typography, Box, FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";

const ChunkingParameters = () => {
	const values = useContext(FormValuesContext);

	const selectedQuasiIdentifiers =
		values[values.data_type]?.quasi_identifiers || [];

	return (
		<>
			{selectedQuasiIdentifiers.map((option: string, index: number) => {
				if (option !== "Blood Group") {
					return (
						<Box
							key={index}
							sx={{
								mt: 2,
								display: "flex",
								justifyContent: "space-around",
								alignItems: "center",
								width: "90%",
							}}
						>
							<Typography variant="h6" sx={{ flex: 0.5 }}>
								{option}
							</Typography>
							<FormLabel sx={{ flex: 1.3 }}>
								Size for {option}
							</FormLabel>
							<TextField
								required={true}
								name={`${values.data_type}.numerical.${option}.size`}
								type="number"
								sx={{ flex: 1, mr: 2 }}
							/>
							<FormLabel sx={{ flex: 1, ml: 2 }}>
								Encode for {option}
							</FormLabel>
							<Box sx={{ flex: 1 }}>
								<Checkboxes
									name={`${values.data_type}.numerical.${option}.encode`}
									data={[
										{
											label: "",
											value: true,
										},
									]}
									checked={option === "BMI"}
									disabled={option === "BMI"}
								/>
							</Box>
						</Box>
					);
				}
				return null;
			})}
		</>
	);
};

export default ChunkingParameters;
