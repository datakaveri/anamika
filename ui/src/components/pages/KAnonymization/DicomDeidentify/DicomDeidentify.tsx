import { useContext } from "react";
import { Alert, Box, Typography } from "@mui/material";
import { FormValuesContext } from "@/components/pages";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { isFreeTextTag, isSelectableTag } from "@/types/dicomTypes";
import {
	dicomConfigWarnings,
	findDoubleAssignedTags,
	readTagTechniques,
	validateDicomConfig,
} from "@/utils/dicomConfig";
import "../SKALD/SKALD.scss";

/**
 * What happens to the file beyond the per-tag techniques, and anything wrong
 * with the assignment above.
 *
 * This used to carry controls — pixel redaction on/off, blackout vs blur,
 * verification on/off, private tags, overlay planes. They are gone because the
 * enclave does not offer them as choices: burned-in text is always blacked out
 * and always verified, and blur was the only alternative on the one field where
 * it would have been actively wrong (it is partially reversible on text, which
 * is the whole point of the pass). A switch whose other position is a mistake is
 * not a setting, and neither is one the pipeline ignores.
 *
 * What is left is worth a panel: the two failure modes a per-tag config has, and
 * a statement of the parts the user does not control.
 */
/** "A", "A and B", "A, B and C". */
const joinNames = (names: string[]) =>
	names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const DicomDeidentify = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);

	const dataType = values?.data_type;
	const slice = values?.[dataType];
	const tagTechniques = readTagTechniques(slice);
	const presentTags = datasetColumns.filter(isSelectableTag);

	const error = validateDicomConfig(tagTechniques);
	const warnings = dicomConfigWarnings(
		tagTechniques,
		presentTags,
		findDoubleAssignedTags(slice)
	);

	// Descriptions this file carries that nothing is doing anything to. No profile
	// assigns them and no warning covers them, so this is the only place the user
	// finds out — and they are the tags most likely to hold a hand-typed name.
	const untouchedFreeText = presentTags.filter((tag) => isFreeTextTag(tag) && !tagTechniques[tag]);

	return (
		<div className="formComponent">
			<Typography variant="h5">Also Applied</Typography>

			<Box sx={{ mt: 2 }}>
				{error && (
					<Alert severity="error" sx={{ mb: 2 }}>
						{error}
					</Alert>
				)}

				{warnings.length > 0 && (
					<Alert severity="warning" sx={{ mb: 2 }}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							{warnings.length === 1 ? "One thing to check" : `${warnings.length} things to check`}
						</Typography>
						<Box component="ul" sx={{ m: 0, pl: 2.5 }}>
							{warnings.map((warning) => (
								<Typography component="li" variant="body2" key={warning}>
									{warning}
								</Typography>
							))}
						</Box>
					</Alert>
				)}

				<Alert severity="info">
					<Typography variant="body2" sx={{ mb: 0.5 }}>
						<strong>Burned-in text is blacked out</strong> wherever it is found in the image,
						and the result is checked to confirm none survived. That covers PHI printed into
						the pixels, which no tag technique can reach — the outcome appears on the output
						screen as the pixel verification status.
					</Typography>
					{untouchedFreeText.length > 0 && (
						<Typography variant="body2" sx={{ mb: 0.5 }}>
							<strong>{joinNames(untouchedFreeText)}</strong>{" "}
							{untouchedFreeText.length === 1 ? "passes" : "pass"} through unchanged. These are
							free-text fields and can contain a hand-typed patient name; there is no
							redact-in-place option for DICOM, so assign{" "}
							<strong>Remove</strong> above if yours are not clean.
						</Typography>
					)}
					<Typography variant="body2" sx={{ mb: 0.5 }}>
						<strong>Private (vendor) tags are always deleted</strong>, whatever is assigned above.
						They have no standard meaning, so nothing can be configured for them, and they
						routinely carry names and IDs.
					</Typography>
					<Typography variant="body2">
						Paths, the UID crosswalk and the recognised-text report are fixed by the secure environment
						and are not configurable — writing either of the latter two beside the output
						would republish the PHI this pipeline exists to remove.
					</Typography>
				</Alert>
			</Box>
		</div>
	);
};

export default DicomDeidentify;
