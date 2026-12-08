import { useEffect } from "react";
import {
	Box,
	Card,
	CardContent,
	CardHeader,
	FormGroup,
	FormControlLabel,
	Radio,
	RadioGroup,
	Typography,
	Paper,
} from "@mui/material";
import { useDispatch, useSelector } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { getIsDirectUpload } from "@/store/directUpload/directUploadSlice";
import { useContext } from "react";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import PersonIcon from "@mui/icons-material/Person";
import ViewListIcon from "@mui/icons-material/ViewList";
import "../styles.scss";

const DPLevelSelector = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	// A direct upload never passes through the Data URLs step (5) — it has no
	// blob URLs to give, and LocalDataSelector clears the ones a sample left
	// behind. Sending Previous there would land on a page whose required fields
	// are empty and whose Next is therefore disabled: a dead end. Go back to
	// where the user actually came from.
	const isDirectUpload = useSelector(getIsDirectUpload);
	const previousStep = isDirectUpload ? 4 : 5;
	const dataType = values?.data_type || "";
	const level = values?.[dataType]?.level || "item";

	useEffect(() => {
		if (dataType && values?.[dataType]?.level === undefined) {
			form.change(`${dataType}.level`, "item");
		}
	}, [dataType, form, values]);

	const handleLevelChange = (newLevel: "user" | "item") => {
		form.change(`${dataType}.level`, newLevel);
	};

	return (
		<>
			<CardHeader title="Select Differential Privacy Level" />

			<div className="formComponent">
				<Box>
					<Typography variant="h6" sx={{ mb: 2 }}>
						Choose aggregation level
					</Typography>

					<Card elevation={2} sx={{ mb: 3 }}>
						<CardContent>
							<FormGroup>
								<RadioGroup
									value={level}
									onChange={(e) =>
										handleLevelChange(e.target.value as "user" | "item")
									}
								>
									<Paper
										elevation={0}
										sx={{
											mb: 2,
											p: 2,
											border: "1px solid",
											borderColor: level === "item" ? "primary.main" : "divider",
											borderRadius: 1,
											cursor: "pointer",
											"&:hover": { bgcolor: "action.hover" },
										}}
										onClick={() => handleLevelChange("item")}
									>
										<FormControlLabel
											value="item"
											control={<Radio />}
											label={
												<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
													<ViewListIcon />
													<Box>
														<Typography variant="body1" fontWeight={500}>
															Item level
														</Typography>
														<Typography variant="caption" color="text.secondary">
															Apply differential privacy at the individual record level
														</Typography>
													</Box>
												</Box>
											}
										/>
									</Paper>
									<Paper
										elevation={0}
										sx={{
											p: 2,
											border: "1px solid",
											borderColor: level === "user" ? "primary.main" : "divider",
											borderRadius: 1,
											cursor: "pointer",
											"&:hover": { bgcolor: "action.hover" },
										}}
										onClick={() => handleLevelChange("user")}
									>
										<FormControlLabel
											value="user"
											control={<Radio />}
											label={
												<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
													<PersonIcon />
													<Box>
														<Typography variant="body1" fontWeight={500}>
															User level
														</Typography>
														<Typography variant="caption" color="text.secondary">
															Apply differential privacy at the user/group level
														</Typography>
													</Box>
												</Box>
											}
										/>
									</Paper>
								</RadioGroup>
							</FormGroup>
						</CardContent>
					</Card>

					<div className="buttons">
						<CustomButton
							startIcon={<ArrowBackIcon />}
							onClick={() => dispatch(incrementByAmount(previousStep))}
						>
							Previous
						</CustomButton>

						<CustomButton
							onClick={() => dispatch(incrementByAmount(7))}
							endIcon={<ArrowForwardIcon />}
						>
							Next
						</CustomButton>
					</div>
				</Box>
			</div>
		</>
	);
};

export default DPLevelSelector;
