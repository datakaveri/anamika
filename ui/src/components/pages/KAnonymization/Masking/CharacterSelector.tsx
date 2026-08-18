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
} from "@mui/material";
import { useMemo } from "react";
import CloseIcon from "@mui/icons-material/Close";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import "./Masking.scss";

export type RegexPattern =
	| { type: "before"; delimiter: string; masking_char?: string; length?: number }
	| { type: "after"; delimiter: string; masking_char?: string; length?: number }
	| { type: "in_between"; start: string; end: string; masking_char?: string };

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

interface CharacterSelectorProps {
	column: string;
	sampleValues: string[];
	selectedIndices: number[];
	maskingChar: string;
	regexPatterns: RegexPattern[];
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

				{sampleValues.length === 0 ? (
					<Box className="masking-no-sample" sx={{ mb: 3, p: 1.5, border: "1px dashed #ccc", borderRadius: 1 }}>
						<Typography variant="body2" color="text.secondary">
							No sample data — character-index selection unavailable. Upload a dataset to enable it.
						</Typography>
					</Box>
				) : (
					<>
						{displaySamples.length > 0 && (
							<Box sx={{ mb: 3 }}>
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

						{maxLength > 0 && (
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
						)}
					</>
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
					/>
				</Box>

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
							/>

							{(pattern.type === "before" || pattern.type === "after") && (
								<TextField
									label="Length"
									type="number"
									value={pattern.length}
									onChange={(e) => {
										const n = parseInt(e.target.value, 10);
										updatePattern(idx, { ...pattern, length: isNaN(n) ? 1 : Math.max(1, n) });
									}}
									size="small"
									inputProps={{ min: 1 }}
									sx={{ width: 110 }}
								/>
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
			</CardContent>
		</Card>
	);
};
