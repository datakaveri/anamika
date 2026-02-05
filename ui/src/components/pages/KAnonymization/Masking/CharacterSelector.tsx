import { Box, Typography, TextField, FormLabel, Card, CardContent } from "@mui/material";
import { useMemo } from "react";
import CloseIcon from "@mui/icons-material/Close";
import "./Masking.scss";

interface CharacterSelectorProps {
	column: string;
	sampleValues: string[];
	selectedIndices: number[];
	onIndicesChange: (indices: number[]) => void;
	onMaskingCharChange: (char: string) => void;
}

export const CharacterSelector = ({
	column,
	sampleValues,
	selectedIndices,
	onIndicesChange,
	onMaskingCharChange,
}: CharacterSelectorProps) => {
	const referenceValue = useMemo(() => {
		if (sampleValues.length === 0) return "";
		return sampleValues.reduce((longest, current) => 
			String(current).length > String(longest).length ? current : longest
		, sampleValues[0]);
	}, [sampleValues]);

	const referenceString = String(referenceValue);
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
		if (value.length <= 1) {
			onMaskingCharChange(value);
		}
	};

	const displaySamples = useMemo(() => {
		const unique = Array.from(new Set(sampleValues.map(v => String(v))));
		return unique.slice(0, 5);
	}, [sampleValues]);

	if (sampleValues.length === 0) {
		return (
			<Box sx={{ mt: 2, p: 2, border: "1px dashed #ccc", borderRadius: 1 }}>
				<Typography variant="body2" color="text.secondary">
					No sample data available for column "{column}"
				</Typography>
			</Box>
		);
	}

	return (
		<Card sx={{ mt: 2, mb: 2 }}>
			<CardContent>
				<Typography variant="h6" sx={{ mb: 2 }}>
					{column}
				</Typography>

				{displaySamples.length > 0 && (
					<Box sx={{ mb: 3 }}>
						<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
							Sample values:
						</Typography>
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
							{displaySamples.map((sample, idx) => (
								<Box
									key={idx}
									sx={{
										p: 1,
										border: "1px solid #e0e0e0",
										borderRadius: 1,
										backgroundColor: "#f5f5f5",
										fontFamily: "monospace",
									}}
								>
									{sample}
								</Box>
							))}
						</Box>
					</Box>
				)}

				{maxLength > 0 && (
					<Box sx={{ mb: 3 }}>
						<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
							Click characters to select positions to mask 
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

				<Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
					<FormLabel sx={{ minWidth: "150px" }}>
						Masking Character:
					</FormLabel>
					<TextField
						onChange={handleMaskingCharChange}
						type="text"
						inputProps={{ maxLength: 1 }}
						sx={{ width: "100px" }}
						placeholder="*"
					/>
				</Box>
			</CardContent>
		</Card>
	);
};
