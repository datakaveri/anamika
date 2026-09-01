import { Box, Chip, MenuItem, Typography } from "@mui/material";
import { Select } from "mui-rff";
import { useContext } from "react";
import { useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { TECHNIQUE_INFO } from "@/components/pages/KAnonymization/techniqueInfo";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { DICOM_TECHNIQUES, isSelectableTag, type DicomTechnique } from "@/types/dicomTypes";

/**
 * A tag selector for one DICOM technique.
 *
 * Same anatomy as the tabular panels (heading, InfoIconContainer, multi-select
 * of chips bound to `${data_type}.<technique>`) because it is the same job: the
 * only difference is that the options are DICOM tags rather than CSV columns,
 * and `datasetColumns` already holds tag keywords for a DICOM dataset.
 *
 * The three DICOM-only techniques share this one component rather than getting a
 * file each — they differ by nothing but their name, heading and option filter,
 * and Suppression/Hashing/Tokenization only have separate files because they
 * predate having more than one of them.
 */

interface Props {
	technique: DicomTechnique;
	heading: string;
	label: string;
	/** Restrict the options — e.g. uid_remap only makes sense on UID tags. */
	only?: string[];
	/** Shown under the heading when no option survives the filter. */
	emptyNote?: string;
}

const DicomTagTechnique = ({ technique, heading, label, only, emptyNote }: Props) => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const dataType = values?.data_type;
	const slice = values?.[dataType] ?? {};

	// A tag already assigned to another technique is not available here. Mirrors
	// getAvailableColumnsFor* in the tabular flow, generalised over every
	// technique rather than the hand-written per-technique exclusion lists.
	const assignedElsewhere = new Set<string>(
		DICOM_TECHNIQUES.filter((t) => t !== technique).flatMap((t) =>
			Array.isArray(slice[t]) ? (slice[t] as string[]) : []
		)
	);

	const options = datasetColumns
		.filter(isSelectableTag)
		.filter((tag) => (only ? only.includes(tag) : true))
		.filter((tag) => !assignedElsewhere.has(tag));

	return (
		<div className="formComponent">
			<Typography variant="h5">{heading}</Typography>
			{options.length === 0 && emptyNote && (
				<Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
					{emptyNote}
				</Typography>
			)}
			<InfoIconContainer label={label} tooltipText={TECHNIQUE_INFO[technique]}>
				<Select
					multiple
					name={`${dataType}.${technique}`}
					margin="dense"
					renderValue={(selected: unknown) => (
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
							{(selected as string[]).map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{options.map((tag) => (
						<MenuItem value={tag} key={tag}>
							{tag}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>
		</div>
	);
};

export default DicomTagTechnique;
