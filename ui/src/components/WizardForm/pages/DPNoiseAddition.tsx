/* eslint-disable @typescript-eslint/no-explicit-any */
import { CardHeader, MenuItem, Chip, Box } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";
import SpatioTemporalGeneralization from "./SpatioTemporalGeneralization";

const DPNoiseAddition = () => {
	const values: any = useContext(FormValuesContext);
	const dpAggregateAttribute =
		values?.[`${values.data_type}`]?.differential_privacy
			?.dp_aggregate_attribute;

	return (
		<>
			<CardHeader title={"Differentially Private Release"} />

			{values.data_type === "spatioTemporal" ? (
				<SpatioTemporalGeneralization />
			) : null}
			<div className="formComponent">
				{values.data_type === "medical" ? (
					<Select
						required={true}
						label="Across which field should the query be contributed?"
						name={`${values.data_type}.differential_privacy.dp_aggregate_attribute`}
						formControlProps={{ margin: "normal" }}
					>
						<MenuItem value={"PIN Code"} key={1}>
							PIN Code
						</MenuItem>
						<MenuItem value={"Gender"} key={2}>
							Gender
						</MenuItem>
					</Select>
				) : (
					<Select
						multiple
						required={true}
						label="Across which field should the query be contributed?"
						name={`${values.data_type}.differential_privacy.dp_aggregate_attribute`}
						formControlProps={{ margin: "normal" }}
						renderValue={(selected: any) => (
							<Box
								sx={{
									display: "flex",
									flexWrap: "wrap",
									gap: 0.5,
								}}
							>
								{selected.map((value: any) => (
									<Chip key={value} label={value} />
								))}
							</Box>
						)}
					>
						<MenuItem value={"HAT"} key={1}>
							HAT
						</MenuItem>
						<MenuItem value={"Date"} key={2}>
							Date
						</MenuItem>
						<MenuItem value={"license_plate"} key={3}>
							license_plate
						</MenuItem>
					</Select>
				)}

				{values.data_type === "medical" ? (
					<Select
						required={true}
						label="On which attribute should this query be contributed?"
						name={`${values.data_type}.differential_privacy.dp_output_attribute`}
						formControlProps={{ margin: "normal" }}
					>
						{dpAggregateAttribute === "PIN Code" && (
							<MenuItem value={"Test Result"} key={1}>
								Test Result
							</MenuItem>
						)}
						{dpAggregateAttribute === "Gender" && (
							<MenuItem value={"Days to Negative"} key={2}>
								Days to Negative
							</MenuItem>
						)}
					</Select>
				) : (
					<Select
						required={true}
						label="On which attribute should this query be contributed?"
						name={`${values.data_type}.differential_privacy.dp_output_attribute`}
						formControlProps={{ margin: "normal" }}
					>
						<MenuItem value={"speed"} key={1}>
							Speed
						</MenuItem>
					</Select>
				)}

				{values.data_type === "medical" ? (
					<Select
						required={true}
						label="What type of statistical query will be performed on the data?"
						name={`${values.data_type}.differential_privacy.dp_query`}
						formControlProps={{ margin: "normal" }}
					>
						{dpAggregateAttribute === "PIN Code" && (
							<MenuItem value="count" key={1}>
								Count
							</MenuItem>
						)}
						{dpAggregateAttribute === "Gender" && (
							<MenuItem value="mean" key={2}>
								Mean
							</MenuItem>
						)}
					</Select>
				) : (
					<Select
						required={true}
						label="What type of statistical query will be performed on the data?"
						name={`${values.data_type}.differential_privacy.dp_query`}
						formControlProps={{ margin: "normal" }}
					>
						<MenuItem value="count" key={1}>
							Count
						</MenuItem>
						<MenuItem value="mean" key={2}>
							Mean
						</MenuItem>
					</Select>
				)}

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Epsilon Value [0.001-100]"
						className="finalFormInput"
						name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
						type="number"
					/>
				</div>
			</div>
		</>
	);
};

export default DPNoiseAddition;
