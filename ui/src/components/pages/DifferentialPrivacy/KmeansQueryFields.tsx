import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	Box,
	Chip,
	FormLabel,
	MenuItem,
	Paper,
	Select,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	TextField,
	Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
	KMEANS_ATTRIBUTE_COUNT,
	KMEANS_BOUNDS_HELPER,
	KMEANS_EPSILON_GUIDANCE,
	KMEANS_EPSILON_PRESETS,
	KMEANS_K_HINT,
	KMEANS_K_MAX,
	KMEANS_K_MIN,
	KMEANS_N_PUBLIC_HELPER,
	isNumericColumn,
	numericColumns,
	type KmeansIssue,
	type KmeansQueryValue,
} from "@/utils/dpKmeans";

/**
 * Configuration for one differentially private k-means query.
 *
 * Written with plain MUI controls rather than mui-rff on purpose. Two reasons:
 *
 *  - `bounds` is keyed by COLUMN NAME, and mui-rff field names are final-form
 *    paths split on "." and "[" — so a column called "a.b" would write to a
 *    nested object while the read stayed flat, and the value would never stick.
 *    Patching the query object wholesale sidesteps the path parser entirely.
 *  - Validation here is cross-field (max > min, K against the grid size, both
 *    attributes numeric and distinct), which is awkward to express one field at
 *    a time. `issues` arrives already computed, and each control looks up its
 *    own message by key, so the text under a field and the text in the Run
 *    button's blocker list are the same sentence.
 */

interface KmeansQueryFieldsProps {
	query: KmeansQueryValue;
	columns: string[];
	columnTypes: Record<string, string>;
	issues: KmeansIssue[];
	onChange: (patch: Partial<KmeansQueryValue>) => void;
}

const numberOrBlank = (value: unknown): string =>
	value === undefined || value === null ? "" : String(value);

const KmeansQueryFields = ({
	query,
	columns,
	columnTypes,
	issues,
	onChange,
}: KmeansQueryFieldsProps) => {
	const options = numericColumns(columns, columnTypes);
	const attributes = Array.isArray(query.attributes) ? query.attributes : [];
	const issueFor = (key: string) => issues.find((issue) => issue.key === key);

	/**
	 * Swap the column in one attribute slot.
	 *
	 * Bounds follow the selection: an entry is kept only while its column is
	 * still selected, so a range typed for a column the user has moved away from
	 * cannot survive into the payload. The incoming column starts with no range —
	 * it is never seeded from the dataset.
	 */
	const changeAttribute = (slot: number, column: string) => {
		const nextAttributes = [...attributes];
		while (nextAttributes.length < KMEANS_ATTRIBUTE_COUNT) nextAttributes.push("");
		nextAttributes[slot] = column;

		const nextBounds: KmeansQueryValue["bounds"] = {};
		nextAttributes.forEach((attribute) => {
			if (!attribute) return;
			const existing = query.bounds?.[attribute];
			if (existing) nextBounds[attribute] = existing;
		});

		onChange({ attributes: nextAttributes, bounds: nextBounds });
	};

	const changeBound = (attribute: string, edge: "min" | "max", value: string) => {
		onChange({
			bounds: {
				...(query.bounds ?? {}),
				[attribute]: { ...(query.bounds?.[attribute] ?? {}), [edge]: value },
			},
		});
	};

	const attributeIssue =
		issueFor("attributes") ??
		attributes.map((a) => issueFor(`attributes:${a}`)).find(Boolean);

	if (options.length < KMEANS_ATTRIBUTE_COUNT) {
		return (
			<Alert severity="warning" sx={{ mt: 1 }}>
				K-means needs two numeric columns and this dataset has{" "}
				{options.length === 0 ? "none" : "only one"}. Choose a different query type,
				or a dataset with numeric fields.
			</Alert>
		);
	}

	return (
		<>
			<FormLabel>Attributes</FormLabel>
			<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
				Exactly two numeric columns — the cluster chart plots one against the other.
			</Typography>
			<Box sx={{ display: "flex", gap: 1.5, mb: attributeIssue ? 0.5 : 1.5 }}>
				{Array.from({ length: KMEANS_ATTRIBUTE_COUNT }).map((_, slot) => {
					const selected = attributes[slot] ?? "";
					const other = attributes[slot === 0 ? 1 : 0];
					// A column already set but not numeric is still shown, flagged —
					// blanking the control would hide the thing the error is about.
					const slotOptions = options.filter((column) => column !== other);
					const showsInvalid = selected && !isNumericColumn(selected, columnTypes);

					return (
						<Select
							key={slot}
							value={selected}
							displayEmpty
							fullWidth
							size="small"
							error={Boolean(attributeIssue)}
							onChange={(event) => changeAttribute(slot, String(event.target.value))}
						>
							<MenuItem value="" disabled>
								{slot === 0 ? "Select first attribute" : "Select second attribute"}
							</MenuItem>
							{showsInvalid && (
								<MenuItem value={selected}>{selected} (not numeric)</MenuItem>
							)}
							{slotOptions.map((column) => (
								<MenuItem key={column} value={column}>
									{column}
								</MenuItem>
							))}
						</Select>
					);
				})}
			</Box>
			{attributeIssue && (
				<Typography variant="caption" color="error" display="block" sx={{ mb: 1.5 }}>
					{attributeIssue.message}
				</Typography>
			)}

			{attributes.filter(Boolean).map((attribute) => {
				const issue = issueFor(`bounds:${attribute}`);
				const bound = query.bounds?.[attribute] ?? {};
				return (
					<Box key={attribute} sx={{ mb: 1.5 }}>
						<FormLabel>Valid range for {attribute}</FormLabel>
						<Box sx={{ display: "flex", gap: 1.5, mt: 0.5 }}>
							<TextField
								label="Minimum"
								type="number"
								size="small"
								fullWidth
								required
								error={Boolean(issue)}
								value={numberOrBlank(bound.min)}
								onChange={(event) => changeBound(attribute, "min", event.target.value)}
								inputProps={{ step: "any" }}
								placeholder="e.g. 0"
							/>
							<TextField
								label="Maximum"
								type="number"
								size="small"
								fullWidth
								required
								error={Boolean(issue)}
								value={numberOrBlank(bound.max)}
								onChange={(event) => changeBound(attribute, "max", event.target.value)}
								inputProps={{ step: "any" }}
								placeholder="e.g. 120"
							/>
						</Box>
						<Typography
							variant="caption"
							color={issue ? "error" : "text.secondary"}
							display="block"
							sx={{ mt: 0.5 }}
						>
							{issue ? issue.message : KMEANS_BOUNDS_HELPER}
						</Typography>
					</Box>
				);
			})}

			<FormLabel>K — number of clusters</FormLabel>
			<TextField
				type="number"
				fullWidth
				size="small"
				margin="dense"
				required
				error={Boolean(issueFor("K"))}
				helperText={issueFor("K")?.message ?? KMEANS_K_HINT}
				value={numberOrBlank(query.K)}
				onChange={(event) => onChange({ K: event.target.value })}
				inputProps={{ min: KMEANS_K_MIN, max: KMEANS_K_MAX, step: 1 }}
			/>

			<Box sx={{ mt: 1.5 }}>
				<FormLabel>Epsilon — privacy budget</FormLabel>
				<Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", my: 0.75 }}>
					{KMEANS_EPSILON_PRESETS.map((preset) => (
						<Chip
							key={preset.label}
							label={`${preset.label} (${preset.value})`}
							size="small"
							onClick={() => onChange({ epsilon: preset.value })}
							color={Number(query.epsilon) === preset.value ? "primary" : "default"}
							variant={Number(query.epsilon) === preset.value ? "filled" : "outlined"}
						/>
					))}
				</Box>
				<TextField
					type="number"
					fullWidth
					size="small"
					required
					error={Boolean(issueFor("epsilon"))}
					helperText={
						issueFor("epsilon")?.message ??
						"Lower is more private and less accurate. The engine picks the grid resolution from it."
					}
					value={numberOrBlank(query.epsilon)}
					onChange={(event) => onChange({ epsilon: event.target.value })}
					inputProps={{ min: 0, step: 0.01 }}
				/>
			</Box>

			<FormLabel sx={{ display: "block", mt: 1.5 }}>Approximate dataset size</FormLabel>
			<TextField
				type="number"
				fullWidth
				size="small"
				margin="dense"
				required
				error={Boolean(issueFor("n_public"))}
				helperText={issueFor("n_public")?.message ?? KMEANS_N_PUBLIC_HELPER}
				value={numberOrBlank(query.n_public)}
				onChange={(event) => onChange({ n_public: event.target.value })}
				inputProps={{ min: 1, step: 1 }}
				placeholder="e.g. 100000"
			/>

			<Accordion disableGutters elevation={0} sx={{ mt: 2, border: "1px solid", borderColor: "divider" }}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography variant="subtitle2">Epsilon guidance</Typography>
				</AccordionSummary>
				<AccordionDetails>
					<Table size="small">
						<TableHead>
							<TableRow>
								<TableCell>Epsilon</TableCell>
								<TableCell>Grid chosen</TableCell>
								<TableCell>Noise per bin</TableCell>
								<TableCell>Character</TableCell>
							</TableRow>
						</TableHead>
						<TableBody>
							{KMEANS_EPSILON_GUIDANCE.map((row) => (
								<TableRow key={row.epsilon}>
									<TableCell>{row.epsilon}</TableCell>
									<TableCell>{row.grid}</TableCell>
									<TableCell>{row.noise}</TableCell>
									<TableCell>{row.character}</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
						Computed for a 100,000-row dataset with K=4; the grid also depends on the
						approximate dataset size and K.
					</Typography>
				</AccordionDetails>
			</Accordion>

			<Accordion disableGutters elevation={0} sx={{ mt: 1, border: "1px solid", borderColor: "divider" }}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography variant="subtitle2">Advanced</Typography>
				</AccordionSummary>
				<AccordionDetails>
					<FormLabel>Grid selection method</FormLabel>
					<Select
						value={query.grid_method ?? "rugnik"}
						fullWidth
						size="small"
						sx={{ mb: 1.5, mt: 0.5 }}
						onChange={(event) =>
							onChange({ grid_method: event.target.value as KmeansQueryValue["grid_method"] })
						}
					>
						<MenuItem value="rugnik">rugnik (recommended)</MenuItem>
						<MenuItem value="eugkm">eugkm</MenuItem>
					</Select>

					<FormLabel>Grid resolution</FormLabel>
					<TextField
						type="number"
						fullWidth
						size="small"
						margin="dense"
						error={Boolean(issueFor("m"))}
						helperText={
							issueFor("m")?.message ??
							"Leave blank to choose it automatically from epsilon. Setting it overrides the grid selection method."
						}
						value={numberOrBlank(query.m)}
						onChange={(event) => onChange({ m: event.target.value })}
						inputProps={{ min: 1, step: 1 }}
					/>

					<FormLabel>Restarts</FormLabel>
					<TextField
						type="number"
						fullWidth
						size="small"
						margin="dense"
						error={Boolean(issueFor("n_init"))}
						helperText={issueFor("n_init")?.message}
						value={numberOrBlank(query.n_init)}
						onChange={(event) => onChange({ n_init: event.target.value })}
						inputProps={{ min: 1, step: 1 }}
					/>

					<FormLabel>Maximum iterations</FormLabel>
					<TextField
						type="number"
						fullWidth
						size="small"
						margin="dense"
						error={Boolean(issueFor("max_iter"))}
						helperText={issueFor("max_iter")?.message}
						value={numberOrBlank(query.max_iter)}
						onChange={(event) => onChange({ max_iter: event.target.value })}
						inputProps={{ min: 1, step: 1 }}
					/>

					<FormLabel>Random seed</FormLabel>
					<TextField
						type="number"
						fullWidth
						size="small"
						margin="dense"
						error={Boolean(issueFor("seed"))}
						helperText={issueFor("seed")?.message ?? "For reproducible results. Leave blank to vary each run."}
						value={numberOrBlank(query.seed)}
						onChange={(event) => onChange({ seed: event.target.value })}
						inputProps={{ step: 1 }}
					/>

					<FormLabel sx={{ display: "block", mt: 1 }}>Negative weight policy</FormLabel>
					<Select
						value={query.negative_weight_policy ?? "floor"}
						fullWidth
						size="small"
						sx={{ mt: 0.5 }}
						onChange={(event) =>
							onChange({
								negative_weight_policy: event.target
									.value as KmeansQueryValue["negative_weight_policy"],
							})
						}
					>
						<MenuItem value="floor">floor</MenuItem>
						<MenuItem value="keep">keep</MenuItem>
					</Select>
					<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
						Leave as floor unless you have been asked to change it.
					</Typography>
				</AccordionDetails>
			</Accordion>

			<Paper variant="outlined" sx={{ mt: 2, p: 1.5 }}>
				<Typography variant="subtitle2" sx={{ mb: 0.5 }}>
					What this returns
				</Typography>
				<Typography variant="body2" color="text.secondary">
					K-means groups records into {query.K || "K"} clusters and returns one
					representative point per cluster — a "typical profile" — with an approximate
					count of how many records each one stands for. The engine buckets the data into
					a grid, adds calibrated noise to the bucket counts once, and clusters the noisy
					counts; individual records are never exposed.
				</Typography>
			</Paper>
		</>
	);
};

export default KmeansQueryFields;
