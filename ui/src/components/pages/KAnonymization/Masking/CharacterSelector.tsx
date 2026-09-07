import {
	Box,
	Typography,
	TextField,
	FormLabel,
	Card,
	CardContent,
	FormControl,
	FormControlLabel,
	Radio,
	RadioGroup,
	Button,
	IconButton,
	Select,
	MenuItem,
} from "@mui/material";
import { useMemo } from "react";
import CloseIcon from "@mui/icons-material/Close";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import "./Masking.scss";

export type RegexLength = number | "all";

export type RegexPattern =
	| { type: "before"; delimiter: string; masking_char?: string; length?: RegexLength }
	| { type: "after"; delimiter: string; masking_char?: string; length?: RegexLength }
	| { type: "in_between"; start: string; end: string; masking_char?: string };

export type MaskingMode = "index" | "regex";

const escapeRegex = (s: unknown) => String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const patternToRegex = (p: RegexPattern): string => {
	if (p.type === "before" && p.delimiter)
		return `^.+?(?=${escapeRegex(p.delimiter)})`;
	if (p.type === "after" && p.delimiter)
		return `(?<=${escapeRegex(p.delimiter)}).+$`;
	if (p.type === "in_between" && (p.start || p.end))
		return `(?<=${escapeRegex(p.start)}).+?(?=${escapeRegex(p.end)})`;
	return "";
};

// Config allows length to be omitted (legacy derived-regex behaviour), the literal
// "all", or a positive integer. Anything else is a PREPROCESS_CONFIG_INVALID on the
// backend, so normalize/validate here to keep the UI from ever emitting it.
export const normalizeRegexLength = (length: unknown): RegexLength | undefined => {
	if (length === undefined || length === null) return undefined;
	if (typeof length === "string" && length.trim().toLowerCase() === "all") return "all";
	const n = typeof length === "number" ? length : Number(length);
	return Number.isInteger(n) && n > 0 ? n : undefined;
};

export const isValidRegexLength = (length: unknown): length is RegexLength =>
	length === "all" || (typeof length === "number" && Number.isInteger(length) && length > 0);

interface CharacterSelectorProps {
	column: string;
	sampleValues: string[];
	selectedIndices: number[];
	maskingChar: string;
	regexPatterns: RegexPattern[];
	mode: MaskingMode;
	onModeChange: (mode: MaskingMode) => void;
	onIndicesChange: (indices: number[]) => void;
	onMaskingCharChange: (char: string) => void;
	onRegexPatternsChange: (patterns: RegexPattern[]) => void;
}

const createEmptyPattern = (type: RegexPattern["type"]): RegexPattern => {
	if (type === "in_between") return { type: "in_between", start: "", end: "" };
	return { type, delimiter: "" };
};

export const CharacterSelector = ({
	column,
	sampleValues,
	selectedIndices,
	maskingChar,
	regexPatterns,
	mode,
	onModeChange,
	onIndicesChange,
	onMaskingCharChange,
	onRegexPatternsChange,
}: CharacterSelectorProps) => {
	const referenceString = useMemo(() => {
		if (sampleValues.length === 0) return "";
		return String(
			sampleValues.reduce(
				(longest, cur) => (String(cur).length > String(longest).length ? cur : longest),
				sampleValues[0]
			)
		);
	}, [sampleValues]);
	const maxLength = referenceString.length;

	const handleCharacterClick = (zeroBasedIndex: number) => {
		const oneBasedIndex = zeroBasedIndex + 1;
		const newIndices = selectedIndices.includes(oneBasedIndex)
			? selectedIndices.filter(i => i !== oneBasedIndex)
			: [...selectedIndices, oneBasedIndex].sort((a, b) => a - b);
		onIndicesChange(newIndices);
	};

	const handleMaskingCharChange = (event: React.ChangeEvent<HTMLInputElement>) => {
		const value = event.target.value;
		if (value.length <= 1) onMaskingCharChange(value);
	};

	const addPattern = () => {
		onRegexPatternsChange([...regexPatterns, createEmptyPattern("before")]);
	};

	const removePattern = (index: number) => {
		onRegexPatternsChange(regexPatterns.filter((_, i) => i !== index));
	};

	const updatePattern = (index: number, next: RegexPattern) => {
		const nextPatterns = [...regexPatterns];
		nextPatterns[index] = next;
		onRegexPatternsChange(nextPatterns);
	};

	const displaySamples = useMemo(
		() => Array.from(new Set(sampleValues.map((v) => String(v)))).slice(0, 5),
		[sampleValues]
	);

	return (
		<Card sx={{ mt: 2, mb: 2 }}>
			<CardContent>
				<Typography variant="h6" sx={{ mb: 2 }}>
					{column}
				</Typography>

				{displaySamples.length > 0 && (
					<Box sx={{ mb: 2 }}>
						<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
							Sample values:
						</Typography>
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
							{displaySamples.map((sample, idx) => (
								<Box key={idx} className="masking-sample-chip" sx={{ p: 1, border: "1px solid", borderColor: "divider", borderRadius: 1, bgcolor: "grey.100", fontFamily: "monospace" }}>
									{sample}
								</Box>
							))}
						</Box>
					</Box>
				)}

				<Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 3 }}>
					<Button
						size="small"
						variant={mode === "index" ? "contained" : "outlined"}
						onClick={() => onModeChange("index")}
					>
						Index-based
					</Button>
					<Button
						size="small"
						variant={mode === "regex" ? "contained" : "outlined"}
						onClick={() => onModeChange("regex")}
					>
						Regex rule based
					</Button>
				</Box>

				{mode === "index" && (
					sampleValues.length === 0 ? (
						<Box className="masking-no-sample" sx={{ mb: 3, p: 1.5, border: "1px dashed #ccc", borderRadius: 1 }}>
							<Typography variant="body2" color="text.secondary">
								No sample data — character-index selection unavailable. Upload a dataset to enable it.
							</Typography>
						</Box>
					) : (
						maxLength > 0 && (
							<Box sx={{ mb: 3 }}>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
									Click characters to select positions to mask (index-based)
								</Typography>
								<Box className="masking-character-row">
									{Array.from(referenceString).map((char, zeroBasedIndex) => {
										const oneBasedIndex = zeroBasedIndex + 1;
										const isSelected = selectedIndices.includes(oneBasedIndex);
										return (
											<Box
												key={zeroBasedIndex}
												className={`masking-character-cell ${isSelected ? "selected" : ""}`}
												onClick={() => handleCharacterClick(zeroBasedIndex)}
												title={`Index ${oneBasedIndex}`}
											>
												<Box className="masking-character-content">
													{isSelected ? (
														<CloseIcon fontSize="small" />
													) : (
														char
													)}
												</Box>
												<Box className="masking-character-index">{oneBasedIndex}</Box>
											</Box>
										);
									})}
								</Box>
								{selectedIndices.length > 0 && (
									<Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
										Selected indices: [{selectedIndices.join(", ")}]
									</Typography>
								)}
							</Box>
						)
					)
				)}

				<Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 3 }}>
					<FormLabel sx={{ minWidth: "150px" }}>Default masking char:</FormLabel>
					<TextField
						value={maskingChar ?? ""}
						onChange={handleMaskingCharChange}
						type="text"
						inputProps={{ maxLength: 1 }}
						sx={{ width: "100px" }}
						placeholder="*"
						helperText="Optional — defaults to *"
					/>
				</Box>

				{mode === "regex" && (
				<Box sx={{ mb: 3 }}>
					<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
						<Typography variant="subtitle2">Regex-based masking rules</Typography>
						<Button
							size="small"
							startIcon={<AddIcon />}
							onClick={addPattern}
							variant="outlined"
						>
							Add regex rule
						</Button>
					</Box>

					{regexPatterns.length === 0 && (
						<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
							No regex rules yet — click "Add regex rule" to define one.
						</Typography>
					)}

					{regexPatterns.map((pattern, idx) => (
						<Box
							key={idx}
							sx={{
								mb: 2,
								p: 2,
								border: "1px solid",
								borderColor: "divider",
								borderRadius: 1,
								display: "flex",
								flexWrap: "wrap",
								alignItems: "flex-end",
								gap: 2,
							}}
						>
							<FormControl component="fieldset" sx={{ m: 0 }}>
								<FormLabel component="legend" sx={{ mb: 0, mr: 1, fontSize: "0.75rem" }}>
									Pattern type
								</FormLabel>
								<RadioGroup
									row
									value={pattern.type}
									onChange={(e) => {
										const t = e.target.value as RegexPattern["type"];
										updatePattern(idx, createEmptyPattern(t));
									}}
								>
									<FormControlLabel value="before" control={<Radio />} label="Before delimiter" />
									<FormControlLabel value="after" control={<Radio />} label="After delimiter" />
									<FormControlLabel value="in_between" control={<Radio />} label="In between" />
								</RadioGroup>
							</FormControl>

							{pattern.type === "before" && (
								<TextField
									label="Delimiter"
									value={pattern.delimiter}
									onChange={(e) => updatePattern(idx, { ...pattern, delimiter: e.target.value })}
									size="small"
									sx={{ width: 120 }}
									placeholder="e.g. ."
									error={!pattern.delimiter}
									helperText={!pattern.delimiter ? "Required" : " "}
								/>
							)}
							{pattern.type === "after" && (
								<TextField
									label="Delimiter"
									value={pattern.delimiter}
									onChange={(e) => updatePattern(idx, { ...pattern, delimiter: e.target.value })}
									size="small"
									sx={{ width: 120 }}
									placeholder="e.g. @"
									error={!pattern.delimiter}
									helperText={!pattern.delimiter ? "Required" : " "}
								/>
							)}
							{pattern.type === "in_between" && (
								<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
									<TextField
										label="Start"
										value={pattern.start}
										onChange={(e) =>
											updatePattern(idx, {
												...pattern,
												start: e.target.value,
											})
										}
										size="small"
										sx={{ width: 80 }}
										placeholder="*"
										error={!pattern.start}
										helperText={!pattern.start ? "Required" : " "}
									/>
									<Typography variant="body2" color="text.secondary">and</Typography>
									<TextField
										label="End"
										value={pattern.end}
										onChange={(e) =>
											updatePattern(idx, {
												...pattern,
												end: e.target.value,
											})
										}
										size="small"
										sx={{ width: 80 }}
										placeholder="@"
										error={!pattern.end}
										helperText={!pattern.end ? "Required" : " "}
									/>
								</Box>
							)}

							<TextField
								label="Mask char"
								value={pattern.masking_char ?? maskingChar ?? "*"}
								onChange={(e) => {
									const v = e.target.value;
									if (v.length <= 1) updatePattern(idx, { ...pattern, masking_char: v });
								}}
								size="small"
								inputProps={{ maxLength: 1 }}
								sx={{ width: 80 }}
								placeholder="*"
								helperText="Optional"
							/>

							{(pattern.type === "before" || pattern.type === "after") && (
								<Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
									<Box sx={{ display: "flex", alignItems: "flex-end", gap: 1 }}>
										<FormControl size="small" sx={{ width: 140 }}>
											<FormLabel sx={{ fontSize: "0.75rem", mb: 0.5 }}>Length</FormLabel>
											<Select
												value={pattern.length === "all" ? "all" : "custom"}
												onChange={(e) => {
													if (e.target.value === "all") {
														updatePattern(idx, { ...pattern, length: "all" });
													} else {
														updatePattern(idx, {
															...pattern,
															length: typeof pattern.length === "number" ? pattern.length : undefined,
														});
													}
												}}
											>
												<MenuItem value="all">All characters</MenuItem>
												<MenuItem value="custom">Custom…</MenuItem>
											</Select>
										</FormControl>
										{pattern.length !== "all" && (
											<TextField
												label="Characters"
												type="number"
												value={pattern.length ?? ""}
												onChange={(e) => {
													const raw = e.target.value;
													if (raw === "") {
														updatePattern(idx, { ...pattern, length: undefined });
														return;
													}
													const n = parseInt(raw, 10);
													updatePattern(idx, { ...pattern, length: isNaN(n) || n < 1 ? 1 : n });
												}}
												size="small"
												inputProps={{ min: 1 }}
												sx={{ width: 110 }}
												placeholder="e.g. 4"
												helperText={pattern.length === undefined ? "Optional — omit for default" : " "}
											/>
										)}
									</Box>
									<Typography variant="caption" color="text.secondary" sx={{ maxWidth: 280 }}>
										"All" masks everything on this side of the first delimiter only; a number masks
										that many characters at every occurrence of the delimiter.
									</Typography>
								</Box>
							)}

							<IconButton
								size="small"
								onClick={() => removePattern(idx)}
								aria-label="Remove rule"
								color="error"
							>
								<DeleteIcon fontSize="small" />
							</IconButton>
						</Box>
					))}
				</Box>
				)}
			</CardContent>
		</Card>
	);
};
