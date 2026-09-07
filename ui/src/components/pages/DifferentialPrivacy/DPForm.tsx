import { Select, TextField } from "mui-rff";
import { useContext, useEffect } from "react";
import { useTheme } from "@mui/material/styles";
import { FormValuesContext, FormControlContext } from "@/components/pages";
import {
	Alert,
	Box,
	Button,
	Card,
	CardContent,
	Chip,
	FormLabel,
	MenuItem,
	Select as MuiSelect,
	Typography,
} from "@mui/material";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import KmeansQueryFields from "./KmeansQueryFields";
import {
	KMEANS_QUERY,
	buildDefaultKmeansQuery,
	isKmeansQuery,
	validateKmeansQuery,
	type KmeansQueryValue,
} from "@/utils/dpKmeans";
import "../styles.scss";

type SupportedQuery = "mean" | "histogram" | "count" | "kmeans";

type QueryFormValue = Omit<KmeansQueryValue, "query"> & {
	query: SupportedQuery;
	attribute?: string;
	bin_width?: number | string;
	/** Bin COUNT across an explicit U-to-V range, the alternative to bin_width. */
	bins?: number | string;
	U?: number | string;
	V?: number | string;
	min_value?: number | string;
	max_value?: number | string;
	count_attribute?: string;
	count_operator?: string;
	count_value?: number | string;
};

/** Every k-means field, so a legacy flat block can be carried into `queries`. */
const KMEANS_KEYS: (keyof KmeansQueryValue)[] = [
	"attributes",
	"bounds",
	"K",
	"n_public",
	"grid_method",
	"m",
	"n_init",
	"max_iter",
	"seed",
	"negative_weight_policy",
];

const buildDefaultQuery = (
	queryType: SupportedQuery,
	source?: Partial<QueryFormValue>,
): QueryFormValue => {
	if (queryType === KMEANS_QUERY) {
		// K-means shares only epsilon with the other queries — its bounds are
		// per-attribute, so min_value/max_value have no meaning here and must not
		// be carried over. Anything the caller already had for k-means is kept.
		const carried: Partial<KmeansQueryValue> = {};
		KMEANS_KEYS.forEach((key) => {
			const value = source?.[key];
			if (value !== undefined) (carried as Record<string, unknown>)[key] = value;
		});
		return {
			...buildDefaultKmeansQuery(),
			...carried,
			...(source?.epsilon !== undefined ? { epsilon: source.epsilon } : {}),
		} as QueryFormValue;
	}

	return {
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
		...(queryType === "histogram"
			? {
					bin_width: source?.bin_width,
					...(source?.bins !== undefined ? { bins: source.bins } : {}),
					...(source?.U !== undefined ? { U: source.U } : {}),
					...(source?.V !== undefined ? { V: source.V } : {}),
				}
			: {}),
		epsilon: source?.epsilon ?? 0.1,
		min_value: source?.min_value ?? 0,
		max_value: source?.max_value ?? 100,
	};
};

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

	if (queryItem.query === KMEANS_QUERY) {
		const attributes = (queryItem.attributes ?? []).filter(Boolean);
		const pair = attributes.length === 2 ? attributes.join(" and ") : "<two attributes>";
		const k = queryItem.K || "<K>";
		return `Item-level k-means: ${k} clusters over ${pair}, each returned as one representative point with an approximate record count.`;
	}

	const attribute = queryItem.attribute || "<attribute>";
	const attributeType = attribute ? columnTypes[attribute] : undefined;
	const isNumericHistogram =
		attributeType === "int" || attributeType === "float";
	const hasBinCount =
		queryItem.bins !== undefined && queryItem.bins !== null && queryItem.bins !== "";
	const hasBinWidth =
		queryItem.bin_width !== undefined && queryItem.bin_width !== null;
	const binWidthText = !isNumericHistogram
		? ""
		: hasBinCount
			? ` in ${String(queryItem.bins)} bins from ${String(queryItem.U ?? queryItem.min_value ?? "?")} to ${String(queryItem.V ?? queryItem.max_value ?? "?")}`
			: hasBinWidth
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

	// K-means is item level only in this release: the user-level variant needs a
	// manually chosen grid resolution and produces no plots yet. Rather than
	// offer a level the run would reject, the choice made on the previous step is
	// corrected here and the reason is stated on screen.
	const hasKmeansQuery = queries.some(isKmeansQuery);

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
			bins: values?.[dataType]?.bins,
			U: values?.[dataType]?.U,
			V: values?.[dataType]?.V,
			epsilon: values?.[dataType]?.epsilon,
			min_value: values?.[dataType]?.min_value,
			max_value: values?.[dataType]?.max_value,
			count_attribute: values?.[dataType]?.count_attribute,
			count_operator: values?.[dataType]?.count_operator,
			count_value: values?.[dataType]?.count_value,
			attributes: values?.[dataType]?.attributes,
			bounds: values?.[dataType]?.bounds,
			K: values?.[dataType]?.K,
			n_public: values?.[dataType]?.n_public,
			grid_method: values?.[dataType]?.grid_method,
			m: values?.[dataType]?.m,
			n_init: values?.[dataType]?.n_init,
			max_iter: values?.[dataType]?.max_iter,
			seed: values?.[dataType]?.seed,
			negative_weight_policy: values?.[dataType]?.negative_weight_policy,
		});
		form.change(`${dataType}.queries`, [initialQuery]);
	}, [dataType, form, values]);

	useEffect(() => {
		if (!dataType || !hasKmeansQuery) return;
		if (values?.[dataType]?.level !== "item") {
			form.change(`${dataType}.level`, "item");
		}
	}, [dataType, form, hasKmeansQuery, values]);

	const addQuery = () => {
		form.change(`${dataType}.queries`, [...queries, buildDefaultQuery("mean")]);
	};

	const removeQuery = (index: number) => {
		form.change(
			`${dataType}.queries`,
			queries.filter((_, idx) => idx !== index),
		);
	};

	/**
	 * Patch one query in place.
	 *
	 * The whole array is rewritten rather than the individual leaf, which keeps
	 * column names out of final-form's field-path parser — `bounds` is keyed by
	 * column name, and a name containing "." would otherwise be read as a nested
	 * path and never round-trip.
	 */
	const updateQueryAt = (index: number, patch: Partial<QueryFormValue>) => {
		form.change(
			`${dataType}.queries`,
			queries.map((query, idx) => (idx === index ? { ...query, ...patch } : query)),
		);
	};

	/**
	 * Changing the query type rebuilds the query from that type's defaults.
	 *
	 * Writing the `query` leaf alone left the previous type's fields behind — for
	 * k-means that means no K, no epsilon and no grid method, so the form opened
	 * blank and the Run button blocked on values the user had never been shown.
	 * buildDefaultQuery carries across what the new type shares with the old.
	 */
	const changeQueryType = (index: number, queryType: SupportedQuery) => {
		form.change(
			`${dataType}.queries`,
			queries.map((query, idx) =>
				idx === index ? buildDefaultQuery(queryType, query) : query,
			),
		);
	};

	return (
		<>
			<div className="formComponent">
				<Box sx={{ "& > *": { marginBottom: "16px" } }}>
					{hasKmeansQuery && (
						<Alert severity="info">
							K-means runs at <strong>item level</strong> in this release, so the
							aggregation level is fixed for this run.
						</Alert>
					)}
					{level === "user" && !hasKmeansQuery && (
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
						const showBinning =
							queryType === "histogram" &&
							attribute &&
							(columnTypes[attribute] === "int" ||
								columnTypes[attribute] === "float");
						// Two ways to bin a numeric histogram, and only one applies at a
						// time: a bin WIDTH, or a bin COUNT across an explicit U-to-V
						// range. A query that arrives carrying `bins` is in count mode.
						const usesBinCount =
							queryItem?.bins !== undefined &&
							queryItem?.bins !== null &&
							queryItem?.bins !== "";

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
									<MuiSelect
										value={queryType}
										margin="dense"
										fullWidth
										required
										onChange={(event) =>
											changeQueryType(
												index,
												event.target.value as SupportedQuery,
											)
										}
									>
										<MenuItem value="mean">Mean</MenuItem>
										<MenuItem value="histogram">Histogram</MenuItem>
										<MenuItem value="count">Count</MenuItem>
										<MenuItem value="kmeans">K-Means</MenuItem>
									</MuiSelect>

									{queryType === KMEANS_QUERY ? (
										<KmeansQueryFields
											query={queryItem as KmeansQueryValue}
											columns={datasetColumns}
											columnTypes={columnTypes}
											issues={validateKmeansQuery(
												queryItem as KmeansQueryValue,
												columnTypes,
											)}
											onChange={(patch) => updateQueryAt(index, patch)}
										/>
									) : (
										<>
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

											{showBinning && (
												<>
													<FormLabel>Binning</FormLabel>
													<Box sx={{ display: "flex", gap: 0.75, my: 0.75 }}>
														<Chip
															label="By bin width"
															size="small"
															color={usesBinCount ? "default" : "primary"}
															variant={usesBinCount ? "outlined" : "filled"}
															onClick={() =>
																updateQueryAt(index, {
																	bins: undefined,
																	U: undefined,
																	V: undefined,
																	bin_width: queryItem?.bin_width ?? 10,
																})
															}
														/>
														<Chip
															label="By bin count"
															size="small"
															color={usesBinCount ? "primary" : "default"}
															variant={usesBinCount ? "filled" : "outlined"}
															onClick={() =>
																updateQueryAt(index, {
																	bin_width: undefined,
																	bins: queryItem?.bins ?? 9,
																	U: queryItem?.U ?? queryItem?.min_value ?? 0,
																	V: queryItem?.V ?? queryItem?.max_value ?? 100,
																})
															}
														/>
													</Box>

													{usesBinCount ? (
														<>
															<FormLabel>Number of bins</FormLabel>
															<TextField
																name={`${dataType}.queries[${index}].bins`}
																type="number"
																fullWidth
																margin="dense"
																required={true}
																inputProps={{ min: 1, step: 1 }}
																placeholder="e.g. 9"
															/>

															<FormLabel>Range start (U)</FormLabel>
															<TextField
																name={`${dataType}.queries[${index}].U`}
																type="number"
																fullWidth
																margin="dense"
																required={true}
																inputProps={{ step: "any" }}
																placeholder="e.g. 0"
															/>

															<FormLabel>Range end (V)</FormLabel>
															<TextField
																name={`${dataType}.queries[${index}].V`}
																type="number"
																fullWidth
																margin="dense"
																required={true}
																inputProps={{ step: "any" }}
																placeholder="e.g. 180"
															/>
														</>
													) : (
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
