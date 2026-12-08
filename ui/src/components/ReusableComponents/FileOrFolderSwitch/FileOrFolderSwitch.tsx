import { Box, ButtonBase } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";

export type FileOrFolder = "file" | "folder";

interface FileOrFolderSwitchProps {
	value: FileOrFolder;
	onChange: (value: FileOrFolder) => void;
	/** The card's accent colour — the selected half is filled with it. */
	accent: string;
	disabled?: boolean;
}

const OPTIONS: { value: FileOrFolder; label: string; icon: JSX.Element }[] = [
	{ value: "file", label: "Single file", icon: <InsertDriveFileOutlinedIcon sx={{ fontSize: 18 }} /> },
	{ value: "folder", label: "Folder", icon: <FolderOutlinedIcon sx={{ fontSize: 18 }} /> },
];

/**
 * "Single file | Folder", the same on every source card that offers both.
 *
 * A segmented control rather than two buttons: what the user is choosing is the
 * SHAPE of their data, and the card's one primary button then does the upload
 * for that shape. Two side-by-side upload buttons made the choice and the action
 * the same click, and read as two different features.
 *
 * The selected half is filled with the card's accent, so the state is legible at
 * a glance and the control visibly belongs to its card — a grey toggle with a
 * caption above it was neither.
 */
const FileOrFolderSwitch = ({ value, onChange, accent, disabled = false }: FileOrFolderSwitchProps) => {
	const isDark = useTheme().palette.mode === "dark";
	return (
		<Box
			role="radiogroup"
			aria-label="Single file or folder"
			sx={{
				display: "flex",
				width: "100%",
				maxWidth: 380,
				p: "3px",
				gap: "3px",
				borderRadius: "12px",
				border: `1.5px solid ${accent}66`,
				background: isDark ? "rgba(255,255,255,0.03)" : `${accent}0d`,
				opacity: disabled ? 0.6 : 1,
			}}
		>
			{OPTIONS.map((option) => {
				const selected = option.value === value;
				return (
					<ButtonBase
						key={option.value}
						role="radio"
						aria-checked={selected}
						disabled={disabled}
						onClick={() => {
							if (!selected) onChange(option.value);
						}}
						sx={{
							flex: 1,
							gap: 0.75,
							height: 36,
							borderRadius: "9px",
							fontSize: 14,
							fontWeight: selected ? 700 : 500,
							color: selected ? "#fff" : accent,
							background: selected ? accent : "transparent",
							boxShadow: selected ? `0 2px 8px ${accent}55` : "none",
							transition: "background-color 0.15s, color 0.15s, box-shadow 0.15s",
							"&:hover": selected ? {} : { background: `${accent}1a` },
							"&.Mui-focusVisible": { outline: `2px solid ${accent}`, outlineOffset: 2 },
						}}
					>
						{option.icon}
						{option.label}
					</ButtonBase>
				);
			})}
		</Box>
	);
};

export default FileOrFolderSwitch;
