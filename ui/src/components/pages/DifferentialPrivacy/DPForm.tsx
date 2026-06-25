import { Select, TextField } from "mui-rff";
import { useContext, useEffect } from "react";
import { useTheme } from "@mui/material/styles";
import { FormValuesContext, FormControlContext } from "@/components/pages";
import {
	Box,
	Button,
	Card,
	CardContent,
	FormLabel,
	MenuItem,
	Typography,
} from "@mui/material";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import "../styles.scss";

type SupportedQuery = "mean" | "histogram" | "count";

interface QueryFormValue {
	query: SupportedQuery;
	attribute?: string;
	bin_width?: number;
	epsilon?: number;
	min_value?: number;
	max_value?: number;
	count_attribute?: string;
	count_operator?: string;
	count_value?: number;
}

const buildDefaultQuery = (
	queryType: SupportedQuery,
	source?: Partial<QueryFormValue>,
): QueryFormValue => ({
	query: queryType,
	...(queryType === "count"
		? {
				count_attribute: source?.count_attribute ?? source?.attribute ?? "",
				count_operator: source?.count_operator ?? ">",
				count_value: source?.count_value ?? 0,
			}
		: {
				attribute: source?.attribute ?? source?.count_attribute ?? "",
			}),
	...(queryType === "histogram" ? { bin_width: source?.bin_width } : {}),
	epsilon: source?.epsilon ?? 0.1,
	min_value: source?.min_value ?? 0,
	max_value: source?.max_value ?? 100,
});

const formatConditionValue = (value: unknown) =>
	value === undefined || value === null || value === ""
		? "<value>"
		: String(value);

const getQueryExplanation = (
	queryItem: QueryFormValue,
	level: "item" | "user",
	columnTypes: Record<string, string>,
): string => {
	if (queryItem.query === "mean") {
		const attribute = queryItem.attribute || "<attribute>";
		if (level === "user") {
			return `User-level mean: average ${attribute} for each user, then aggregate across users.`;
		}
		return `Item-level mean: average ${attribute} across all records.`;
	}

	if (queryItem.query === "count") {
		const countAttribute = queryItem.count_attribute || "<attribute>";
		const countOperator = queryItem.count_operator || "<operator>";
		const countValue = formatConditionValue(queryItem.count_value);
		if (level === "user") {
			return `User-level count: users with at least one record where ${countAttribute} ${countOperator} ${countValue}.`;
		}
		return `Item-level count: records where ${countAttribute} ${countOperator} ${countValue}.`;
	}

	const attribute = queryItem.attribute || "<attribute>";
	const attributeType = attribute ? columnTypes[attribute] : undefined;
	const isNumericHistogram =
		attributeType === "int" || attributeType === "float";
	const hasBinWidth =
		queryItem.bin_width !== undefined && queryItem.bin_width !== null;
	const binWidthText =
		isNumericHistogram && hasBinWidth
			? ` with bin width ${String(queryItem.bin_width)}`
			: "";
	if (level === "user") {
		return `User-level histogram: distribution of ${attribute} aggregated by user contributions${binWidthText}.`;
	}
	return `Item-level histogram: distribution of ${attribute} across records${binWidthText}.`;
};

const DPForm = () => {
	const dpTheme = useTheme();
	const isDark = dpTheme.palette.mode === "dark";
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const dataType = values?.data_type || "";
	const datasetColumns = useSelector(getDatasetColumns);
	const columnTypes = useSelector(getDatasetColumnTypes);
	const level = values?.[dataType]?.level || "item";
	const queries: QueryFormValue[] = values?.[dataType]?.queries || [];
	const countOperators = [">", ">=", "<", "<=", "==", "!="];

	useEffect(() => {
		if (!dataType) {
			return;
		}

		const currentQueries = values?.[dataType]?.queries;
		if (Array.isArray(currentQueries) && currentQueries.length > 0) {
			return;
		}

		const legacyQueryType =
			(values?.[dataType]?.query as SupportedQuery | undefined) || "mean";
		const initialQuery = buildDefaultQuery(legacyQueryType, {
			attribute: values?.[dataType]?.attribute,
			bin_width: values?.[dataType]?.bin_width,
			epsilon: values?.[dataType]?.epsilon,
			min_value: values?.[dataType]?.min_value,
			max_value: values?.[dataType]?.max_value,
			count_attribute: values?.[dataType]?.count_attribute,
			count_operator: values?.[dataType]?.count_operator,
			count_value: values?.[dataType]?.count_value,
		});
		form.change(`${dataType}.queries`, [initialQuery]);
	}, [dataType, form, values]);

	const addQuery = () => {
		form.change(`${dataType}.queries`, [...queries, buildDefaultQuery("mean")]);
	};

	const removeQuery = (index: number) => {
		form.change(
			`${dataType}.queries`,
			queries.filter((_, idx) => idx !== index),
		);
	};

	return (
		<>
			<div className="formComponent">
				<Box sx={{ "& > *": { marginBottom: "16px" } }}>
					{level === "user" && (
						<>
							<FormLabel>User column</FormLabel>
							<Select
								name={`${dataType}.user_column`}
								margin="dense"
								fullWidth
								required={true}
							>
								<MenuItem value="" disabled>
									Select user column
								</MenuItem>
								{datasetColumns.map((col) => (
									<MenuItem key={col} value={col}>
										{col}
									</MenuItem>
								))}
							</Select>
						</>
					)}
					<Box
						sx={{
							display: "flex",
							alignItems: "center",
							justifyContent: "space-between",
						}}
					>
						<Typography variant="h6">Queries</Typography>
						<Button variant="outlined" onClick={addQuery}>
							Add query
						</Button>
					</Box>

					{queries.map((queryItem, index) => {
						const queryType = queryItem?.query || "mean";
						const attribute =
							queryType === "count"
								? queryItem?.count_attribute || ""
								: queryItem?.attribute || "";
						const showBinWidth =
							queryType === "histogram" &&
							attribute &&
							(columnTypes[attribute] === "int" ||
								columnTypes[attribute] === "float");

						return (
							<Card key={`query-${index}`} variant="outlined">
								<CardContent>
									<Box
										sx={{
											display: "flex",
											alignItems: "center",
											justifyContent: "space-between",
											mb: 2,
										}}
									>
										<Typography variant="subtitle1" fontWeight={600}>
											Query {index + 1}
										</Typography>
										{queries.length > 1 && (
											<Button
												color="error"
												variant="text"
												onClick={() => removeQuery(index)}
											>
												Remove
											</Button>
										)}
									</Box>

									<FormLabel>Query type</FormLabel>
									<Select
										name={`${dataType}.queries[${index}].query`}
										margin="dense"
										fullWidth
										required={true}
									>
										<MenuItem value="" disabled>
											Select query
										</MenuItem>
										<MenuItem value="mean">Mean</MenuItem>
										<MenuItem value="histogram">Histogram</MenuItem>
										<MenuItem value="count">Count</MenuItem>
									</Select>

									{queryType === "count" ? (
										<>
											<FormLabel>Count attribute</FormLabel>
											<Select
												name={`${dataType}.queries[${index}].count_attribute`}
												margin="dense"
												fullWidth
												required={true}
											>
												<MenuItem value="" disabled>
													Select attribute
												</MenuItem>
												{datasetColumns.map((col) => (
													<MenuItem key={col} value={col}>
														{col}
													</MenuItem>
												))}
											</Select>

											<FormLabel>Count operator</FormLabel>
											<Select
												name={`${dataType}.queries[${index}].count_operator`}
												margin="dense"
												fullWidth
												required={true}
											>
												<MenuItem value="" disabled>
													Select operator
												</MenuItem>
												{countOperators.map((operator) => (
													<MenuItem key={operator} value={operator}>
														{operator}
													</MenuItem>
												))}
											</Select>

											<FormLabel>Count value</FormLabel>
											<TextField
												name={`${dataType}.queries[${index}].count_value`}
												type="number"
												fullWidth
												margin="dense"
												required={true}
												inputProps={{ step: "any" }}
												placeholder="e.g. 40"
											/>
										</>
									) : (
										<>
											<FormLabel>Attribute</FormLabel>
											<Select
												name={`${dataType}.queries[${index}].attribute`}
												margin="dense"
												fullWidth
												required={true}
											>
												<MenuItem value="" disabled>
													Select attribute
												</MenuItem>
												{datasetColumns.map((col) => (
													<MenuItem key={col} value={col}>
														{col}
													</MenuItem>
												))}
											</Select>
										</>
									)}

									{showBinWidth && (
										<>
											<FormLabel>Bin width</FormLabel>
											<InfoIconContainer tooltipText="Integer bin width for histogram (0 to infinity)">
												<TextField
													name={`${dataType}.queries[${index}].bin_width`}
													type="number"
													fullWidth
													margin="dense"
													required={true}
													inputProps={{ min: 1, step: 1 }}
													placeholder="e.g. 10"
												/>
											</InfoIconContainer>
										</>
									)}

									<FormLabel>Epsilon</FormLabel>
									<InfoIconContainer tooltipText="Privacy budget: higher values allow more accuracy but less privacy">
										<TextField
											name={`${dataType}.queries[${index}].epsilon`}
											type="number"
											fullWidth
											margin="dense"
											required={true}
											inputProps={{
												min: 0,
												max: 100,
												step: 0.01,
											}}
											placeholder="e.g. 0.1"
										/>
									</InfoIconContainer>

									{!(queryType === "histogram" && attribute && columnTypes[attribute] === "string") && (
										<>
											<FormLabel>Min value</FormLabel>
											<TextField
												name={`${dataType}.queries[${index}].min_value`}
												type="number"
												fullWidth
												margin="dense"
												required={true}
												inputProps={{ step: "any" }}
												placeholder="e.g. 0"
											/>

											<FormLabel>Max value</FormLabel>
											<TextField
												name={`${dataType}.queries[${index}].max_value`}
												type="number"
												fullWidth
												margin="dense"
												required={true}
												inputProps={{ step: "any" }}
												placeholder="e.g. 100"
											/>
										</>
									)}
									<Box
										sx={{
											mt: 2,
											p: 1.5,
											borderRadius: 1.5,
											border: isDark ? "1px solid rgba(45,212,167,0.25)" : "1px solid #d5deea",
											backgroundColor: isDark ? "rgba(14,20,32,0.55)" : "#f7fbff",
										}}
									>
										<Typography variant="subtitle2" sx={{ mb: 0.5 }}>
											Query Explanation
										</Typography>
										<Typography variant="body2" color="text.secondary">
											{getQueryExplanation(
												queryItem,
												level,
												columnTypes,
											)}
										</Typography>
									</Box>
								</CardContent>
							</Card>
						);
					})}
				</Box>
			</div>
		</>
	);
};

export default DPForm;
