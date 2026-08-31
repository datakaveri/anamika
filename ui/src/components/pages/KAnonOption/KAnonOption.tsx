import {
	Box,
	Card,
	CardContent,
	CardHeader,
	FormGroup,
	FormControlLabel,
	Checkbox,
	Typography,
	Divider,
	Paper,
} from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { useContext } from "react";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import "../styles.scss";
import "./styles.scss";

const KAnonOption = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	const operations = values?.operations || [];
	const handleKAnonChange = (operation: "k_anonymize" | "SKALD") => {
		const otherOps = operations.filter(
			(op) => op !== "k_anonymize" && op !== "SKALD" && op !== "k-anonymity",
		);

		if (operations.includes(operation)) {
			form.change("operations", otherOps);
		} else {
			if (operation === "SKALD") {
				form.change("operations", [...otherOps, "SKALD", "k-anonymity"]);
			} else {
				form.change("operations", [...otherOps, operation]);
			}
		}
	};

	const handleOperationToggle = (operation: string) => {
		if (operations.includes(operation)) {
			form.change(
				"operations",
				operations.filter((op) => op !== operation),
			);
		} else {
			form.change("operations", [...operations, operation]);
		}
	};

	return (
		<>
			<CardHeader title={"Choose Anonymization Operations"} />

			<div className="formComponent">
				<Box className="kanon-option-container">
					<Typography variant="h6" className="kanon-header">
						Configure Your Privacy Operations
					</Typography>

					{/* K-Anonymization Method Card */}
					<Card elevation={2} className="kanon-section-card">
						<CardContent>
							<Box className="kanon-section-header">
								<Typography
									variant="subtitle1"
									className="kanon-section-title"
								>
									K-Anonymization Method
								</Typography>
							</Box>
							<Divider className="kanon-divider" />
							<FormGroup>
								{/* <Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("k_anonymize") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"k_anonymize",
												)}
												onChange={() =>
													handleKAnonChange(
														"k_anonymize",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													K-Anonymization (ARX)
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Standard k-anonymization
													using ARX library
												</Typography>
											</Box>
										}
									/>
								</Paper> */}
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("SKALD") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"SKALD",
												)}
												onChange={() =>
													handleKAnonChange(
														"SKALD",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													K-Anonymization (SKALD)
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													SKALD method with chunking
													support
												</Typography>
											</Box>
										}
									/>
								</Paper>
							</FormGroup>
						</CardContent>
					</Card>

					{/* Additional Operations Card */}
					<Card elevation={2} className="kanon-section-card">
						<CardContent>
							<Box className="kanon-section-header">
								<Typography
									variant="subtitle1"
									className="kanon-section-title"
								>
									Additional Operations
								</Typography>
							</Box>
							<Divider className="kanon-divider" />
							<FormGroup>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("suppress") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"suppress",
												)}
												onChange={() =>
													handleOperationToggle(
														"suppress",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Suppression
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Remove or suppress sensitive
													data records
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("encrypt") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"encrypt",
												)}
												onChange={() =>
													handleOperationToggle(
														"encrypt",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Encryption
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Encrypt data for additional
													security
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("hashing_with_salt") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"hashing_with_salt",
												)}
												onChange={() =>
													handleOperationToggle(
														"hashing_with_salt",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Hashing
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Hash data values with salt
													for enhanced security
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("masking") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"masking",
												)}
												onChange={() =>
													handleOperationToggle(
														"masking",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Masking
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Mask sensitive data by
													replacing characters with
													symbols
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("tokenization") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"tokenization",
												)}
												onChange={() =>
													handleOperationToggle(
														"tokenization",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Tokenization
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Replace sensitive values with
													unique tokens
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("charcloak") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"charcloak",
												)}
												onChange={() =>
													handleOperationToggle(
														"charcloak",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Charcloak
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Character-level obfuscation
													for sensitive data
												</Typography>
											</Box>
										}
									/>
								</Paper>
								<Paper
									elevation={0}
									className={`kanon-option-paper ${operations.includes("free_text_anonymization") ? "selected" : ""}`}
								>
									<FormControlLabel
										className="kanon-option-label"
										control={
											<Checkbox
												checked={operations.includes(
													"free_text_anonymization",
												)}
												onChange={() =>
													handleOperationToggle(
														"free_text_anonymization",
													)
												}
												color="primary"
											/>
										}
										label={
											<Box>
												<Typography
													variant="body1"
													className="option-title"
												>
													Free Text Anonymization
												</Typography>
												<Typography
													variant="caption"
													className="option-description"
												>
													Anonymise free-text columns like
													remarks or descriptions
												</Typography>
											</Box>
										}
									/>
								</Paper>
							</FormGroup>
						</CardContent>
					</Card>

					{/* Error Message */}
					{operations.length === 0 && (
						<Paper elevation={0} className="kanon-error-paper">
							<Typography className="kanon-error-text">
								Please select at least one operation to proceed
							</Typography>
						</Paper>
					)}
				</Box>

				{/* Navigation Buttons */}
				<div className="buttons">
					<CustomButton
						startIcon={<ArrowBackIcon />}
						onClick={() => {
							dispatch(incrementByAmount(2));
						}}
					>
						Previous
					</CustomButton>

					<CustomButton
						onClick={() => {
							dispatch(incrementByAmount(4));
						}}
						endIcon={<ArrowForwardIcon />}
						disabled={operations.length === 0}
					>
						Next
					</CustomButton>
				</div>
			</div>
		</>
	);
};

export default KAnonOption;
