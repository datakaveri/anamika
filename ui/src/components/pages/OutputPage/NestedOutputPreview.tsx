import { useMemo, useState } from "react";
import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	AlertTitle,
	Box,
	Chip,
	MenuItem,
	Table,
	TableBody,
	TableCell,
	TableContainer,
	TableHead,
	TableRow,
	TextField,
	Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { nestedConfigTechniques, nestedOutputProblem, valuesAtPath } from "@/utils/nestedJson";

/**
 * Before/after for a nested JSON run, field by field.
 *
 * The tabular BeforeAfterCard lays records out as a table of top-level keys,
 * which for a nested document means `district_details` = "[object Object]" and
 * no way to see what happened to `district_details.name`. Here each path is a
 * row: its technique, the value it had, and the value it has now, for one
 * record at a time.
 *
 * Techniques come from the config that was submitted, not the live form, so the
 * table describes the run that produced this output.
 */

const LABEL: Record<string, string> = {
	keep: "Released unchanged",
	suppress: "Suppressed",
	hashing_with_salt: "Hashed",
	charcloak: "Scrambled",
	masking: "Masked",
	tokenization: "Tokenized",
	encrypt: "Encrypted",
};

const mono = { fontFamily: "monospace", fontSize: "0.78rem", wordBreak: "break-all" } as const;

/** One cell's worth of a path's values: the first, plus how many more a list holds. */
const show = (values: unknown[]): { text: string; present: boolean } => {
	const present = values.filter((v) => v !== undefined);
	if (!present.length) return { text: "", present: false };
	const first = present[0];
	const text = first === null ? "null" : typeof first === "object" ? JSON.stringify(first) : String(first);
	return { text: present.length > 1 ? `${text}  (+${present.length - 1} more)` : text, present: true };
};

interface Props {
	beforeRows: Record<string, unknown>[];
	afterRows: Record<string, unknown>[];
	/** The submitted config's nested_json section. */
	section: Record<string, any>;
}

const NestedOutputPreview = ({ beforeRows, afterRows, section }: Props) => {
	const [index, setIndex] = useState(0);
	const techniques = useMemo(() => nestedConfigTechniques(section), [section]);
	const paths = Object.keys(techniques);
	const problem = nestedOutputProblem(beforeRows, afterRows);
	const count = Math.min(beforeRows.length, afterRows.length);

	if (problem === "key-material") {
		return (
			<Alert severity="error" sx={{ mb: 2 }}>
				<AlertTitle>This file is the run's key material, not the anonymised documents</AlertTitle>
				The secure environment returned the run's hash salt in place of the de-identified documents.
				This is a known enclave issue with nested JSON runs. With the salt, anyone can hash guesses,
				such as every possible phone number, and match them to hashed values. Do not share this file
				or treat it as the anonymised dataset, and rerun once the enclave is fixed.
			</Alert>
		);
	}
	if (problem === "unrelated") {
		return (
			<Alert severity="warning" sx={{ mb: 2 }}>
				<AlertTitle>This output does not look like your documents</AlertTitle>
				None of its fields match the uploaded file. The secure environment may have returned a
				different file from the run (a known issue with nested JSON runs). Check it before using it.
			</Alert>
		);
	}
	if (!count || !paths.length) return null;

	const before = beforeRows[index];
	const after = afterRows[index];
	const rows = paths.map((path) => {
		const technique = techniques[path];
		const b = show(valuesAtPath([before], path));
		const a = show(valuesAtPath([after], path));
		return { path, technique, b, a, changed: a.present && b.text !== a.text };
	});
	const removed = rows.filter((r) => r.b.present && !r.a.present).length;
	const transformed = rows.filter((r) => r.changed).length;
	// A field configured to be released, or transformed, that is missing from the
	// output is not what was asked for. Worth flagging rather than blending in.
	const unexpectedlyMissing = rows.filter((r) => r.b.present && !r.a.present && r.technique !== "suppress");

	return (
		<Box sx={{ mt: 2, mb: 2 }}>
			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, mb: 1.5 }}>
				<Box>
					<Typography variant="subtitle1" fontWeight={700}>
						Before vs After Anonymisation
					</Typography>
					<Box sx={{ display: "flex", gap: 0.75, mt: 0.5, flexWrap: "wrap" }}>
						<Chip size="small" label={`${paths.length} fields`} variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
						{removed > 0 && (
							<Chip size="small" label={`${removed} removed`} color="error" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
						)}
						{transformed > 0 && (
							<Chip size="small" label={`${transformed} transformed`} color="success" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
						)}
					</Box>
				</Box>
				{count > 1 && (
					<TextField
						select
						size="small"
						label="Record"
						value={index}
						onChange={(e) => setIndex(Number(e.target.value))}
						sx={{ minWidth: 140 }}
					>
						{Array.from({ length: count }, (_, i) => (
							<MenuItem key={i} value={i}>
								{i + 1} of {count}
							</MenuItem>
						))}
					</TextField>
				)}
			</Box>

			{unexpectedlyMissing.length > 0 && (
				<Alert severity="warning" sx={{ mb: 1.5 }}>
					{unexpectedlyMissing.length} field{unexpectedlyMissing.length === 1 ? " was" : "s were"} not suppressed
					but {unexpectedlyMissing.length === 1 ? "is" : "are"} missing from this record of the output:{" "}
					<Box component="span" sx={mono}>
						{unexpectedlyMissing.map((r) => r.path).join(", ")}
					</Box>
				</Alert>
			)}

			<TableContainer sx={{ maxHeight: 520, border: 1, borderColor: "divider", borderRadius: 1 }}>
				<Table size="small" stickyHeader>
					<TableHead>
						<TableRow>
							<TableCell>Field</TableCell>
							<TableCell>Technique</TableCell>
							<TableCell>Before</TableCell>
							<TableCell>After</TableCell>
						</TableRow>
					</TableHead>
					<TableBody>
						{rows.map((r) => (
							<TableRow key={r.path}>
								<TableCell sx={mono}>{r.path}</TableCell>
								<TableCell>
									<Typography variant="body2">{LABEL[r.technique] ?? r.technique}</Typography>
								</TableCell>
								<TableCell sx={{ ...mono, color: "text.secondary" }}>{r.b.present ? r.b.text : "—"}</TableCell>
								<TableCell
									sx={{
										...mono,
										color: !r.a.present ? "text.disabled" : r.changed ? "success.main" : undefined,
										fontWeight: r.changed ? 600 : undefined,
									}}
								>
									{r.a.present ? r.a.text : r.b.present ? "removed" : "—"}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</TableContainer>
			<Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, display: "block" }}>
				Green = transformed · removed = not in the output. A list shows its first value.
			</Typography>

			<Accordion disableGutters sx={{ mt: 2 }}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography variant="body2">Anonymised record {index + 1} as JSON</Typography>
				</AccordionSummary>
				<AccordionDetails>
					<Box
						component="pre"
						sx={{ ...mono, m: 0, p: 1.5, maxHeight: 360, overflow: "auto", bgcolor: "action.hover", borderRadius: 1, whiteSpace: "pre", wordBreak: "normal" }}
					>
						{JSON.stringify(after, null, 2)}
					</Box>
				</AccordionDetails>
			</Accordion>
		</Box>
	);
};

export default NestedOutputPreview;
