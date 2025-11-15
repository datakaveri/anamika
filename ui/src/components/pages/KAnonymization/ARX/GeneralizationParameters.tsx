import { TextField } from "mui-rff";
import { Typography, Box, FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";

const GeneralizationParameters = () => {
	const values = useContext(FormValuesContext);

	const selectedGeneralizationOptions =
		values[values.data_type]?.generalize || [];

	return (
		<>
			{selectedGeneralizationOptions.map(
				(option: string, index: number) =>
					option !== "PIN Code" ? (
						<Box
							key={index}
							sx={{
								mt: 2,
								display: "flex",
								justifyContent: "space-around",
								width: "90%",
							}}
						>
							<Typography variant="h6" sx={{ flex: 0.5 }}>
								{option}
							</Typography>
							<FormLabel sx={{ flex: 1.3 }}>
								Level 1 width for {option}
							</FormLabel>
							<TextField
								required={true}
								name={`${values.data_type}.width.${option}`}
								type="number"
								sx={{ flex: 1, mr: 2 }}
							/>
							<FormLabel sx={{ flex: 1, ml: 2 }}>
								Number of Levels for {option}
							</FormLabel>
							<TextField
								required={true}
								name={`${values.data_type}.levels.${option}`}
								type="number"
								sx={{ flex: 1 }}
							/>
						</Box>
					) : null,
			)}
		</>
	);
};

export default GeneralizationParameters;
