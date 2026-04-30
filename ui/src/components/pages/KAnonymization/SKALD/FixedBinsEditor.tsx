import { Box, Button, IconButton, TextField, Typography, Alert } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";

export interface Bin {
	from: number;
	to: number;
}

interface FixedBinsEditorProps {
	column: string;
	bins: Bin[];
	onChange: (bins: Bin[]) => void;
}

const validateBins = (bins: Bin[]): string | null => {
	for (let i = 0; i < bins.length; i++) {
		if (bins[i].from > bins[i].to) {
			return `Bin ${i + 1}: "from" (${bins[i].from}) must be ≤ "to" (${bins[i].to})`;
		}
		if (i > 0 && bins[i].from < bins[i - 1].to) {
			return `Bins ${i} and ${i + 1} overlap (bin ${i} ends at ${bins[i - 1].to}, bin ${i + 1} starts at ${bins[i].from})`;
		}
	}
	return null;
};

const FixedBinsEditor = ({ column, bins, onChange }: FixedBinsEditorProps) => {
	const validationError = validateBins(bins);

	const handleAdd = () => {
		const lastTo = bins.length > 0 ? bins[bins.length - 1].to : 0;
		onChange([...bins, { from: lastTo, to: lastTo + 10 }]);
	};

	const handleRemove = (index: number) => {
		onChange(bins.filter((_, i) => i !== index));
	};

	const handleChange = (
		index: number,
		field: "from" | "to",
		raw: string,
	) => {
		const value = parseInt(raw, 10);
		if (isNaN(value)) return;
		onChange(bins.map((b, i) => (i === index ? { ...b, [field]: value } : b)));
	};

	return (
		<Box sx={{ mt: 1, pl: 1.5, borderLeft: "2px solid #90caf9" }}>
			<Typography
				variant="caption"
				sx={{ color: "text.secondary", display: "block", mb: 0.75 }}
			>
				Fixed bins for <strong>{column}</strong>
			</Typography>

			{bins.map((bin, i) => (
				<Box
					key={i}
					sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.75 }}
				>
					<TextField
						label="From"
						type="number"
						size="small"
						value={bin.from}
						onChange={(e) => handleChange(i, "from", e.target.value)}
						sx={{ width: 90 }}
						inputProps={{ step: 1 }}
					/>
					<Typography variant="body2" sx={{ color: "text.secondary" }}>
						—
					</Typography>
					<TextField
						label="To"
						type="number"
						size="small"
						value={bin.to}
						onChange={(e) => handleChange(i, "to", e.target.value)}
						sx={{ width: 90 }}
						inputProps={{ step: 1 }}
					/>
					<IconButton size="small" onClick={() => handleRemove(i)} color="error">
						<DeleteIcon fontSize="small" />
					</IconButton>
				</Box>
			))}

			<Button
				size="small"
				startIcon={<AddIcon />}
				onClick={handleAdd}
				sx={{ mt: 0.25 }}
			>
				Add Bin
			</Button>

			{validationError && (
				<Alert severity="error" sx={{ mt: 1, py: 0.5, fontSize: "0.75rem" }}>
					{validationError}
				</Alert>
			)}
		</Box>
	);
};

export default FixedBinsEditor;
