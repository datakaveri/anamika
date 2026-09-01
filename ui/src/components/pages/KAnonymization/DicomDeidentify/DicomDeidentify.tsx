import { useContext, useEffect } from "react";
import {
	Alert,
	Box,
	FormControlLabel,
	Radio,
	RadioGroup,
	Switch,
	TextField,
	Typography,
} from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import {
	DICOM_OPTION_DEFAULTS,
	isSelectableTag,
	type PixelMethod,
} from "@/types/dicomTypes";
import {
	dicomConfigWarnings,
	findDoubleAssignedTags,
	readDicomOptions,
	readTagTechniques,
	validateDicomConfig,
} from "@/utils/dicomConfig";
import "../SKALD/SKALD.scss";

/** Title Case header, lowercase helper line, then the control. */
const Section = ({
	title,
	helper,
	children,
}: {
	title: string;
	helper: string;
	children: React.ReactNode;
}) => (
	<Box sx={{ mb: 3 }}>
		<Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
			{title}
		</Typography>
		<Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
			{helper}
		</Typography>
		{children}
	</Box>
);

/**
 * The settings that apply to the whole DICOM file rather than to any one tag.
 *
 * Everything selectable per tag lives in the technique panels above this, the
 * same as the tabular flow. What is left is the pixel data — PHI printed into
 * the image, which no tag policy can reach — and two whole-file switches.
 */
const DicomDeidentify = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);

	const dataType = values?.data_type;
	const base = `${dataType}.dicom_options`;
	const slice = values?.[dataType];
	const options = readDicomOptions(slice?.dicom_options);
	const tagTechniques = readTagTechniques(slice);
	const presentTags = datasetColumns.filter(isSelectableTag);

	const error = validateDicomConfig(tagTechniques, options);
	const warnings = dicomConfigWarnings(
		tagTechniques,
		options,
		presentTags,
		findDoubleAssignedTags(slice)
	);
	const isShifting = Object.values(tagTechniques).includes("date_shift");

	// Seed the defaults once so the emitted config is complete even if the user
	// accepts everything without touching a control.
	useEffect(() => {
		if (!dataType) return;
		if (!values?.[dataType]?.dicom_options) {
			form.change(base, { ...DICOM_OPTION_DEFAULTS });
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [dataType]);

	const set = (key: string, value: unknown) => form.change(`${base}.${key}`, value);

	return (
		<div className="formComponent">
			<Typography variant="h5">Pixel Data & File Options</Typography>

			<Box sx={{ mt: 2 }}>
				<Section
					title="Burned-in Text"
					helper="PHI printed into the image itself, which no tag technique can reach"
				>
					<FormControlLabel
						control={
							<Switch
								checked={options.redact_burned_in_text}
								onChange={(e) => set("redact_burned_in_text", e.target.checked)}
							/>
						}
						label="Redact burned-in text"
					/>

					{options.redact_burned_in_text && (
						<Box sx={{ pl: 1.5, mt: 0.5 }}>
							<RadioGroup
								row
								value={options.pixel_method}
								onChange={(e) => set("pixel_method", e.target.value as PixelMethod)}
							>
								<FormControlLabel value="black" control={<Radio size="small" />} label="blackout" />
								<FormControlLabel
									value="blur"
									control={<Radio size="small" />}
									label="blur (partially reversible)"
								/>
							</RadioGroup>
							<FormControlLabel
								control={
									<Switch
										size="small"
										checked={options.verify_pixels}
										onChange={(e) => set("verify_pixels", e.target.checked)}
									/>
								}
								label="Verify no text survives redaction"
							/>
							<Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
								Re-runs detection over the redacted image; the result appears on the output
								screen as the pixel verification status.
							</Typography>
						</Box>
					)}
				</Section>

				{isShifting && (
					<Section
						title="Date Shift"
						helper="one constant offset for every tag assigned the date shift technique"
					>
						<TextField
							size="small"
							type="number"
							label="Days"
							value={options.date_shift_days}
							onChange={(e) => set("date_shift_days", Math.trunc(Number(e.target.value) || 0))}
							sx={{ maxWidth: 320 }}
							helperText="Intervals between studies survive; the absolute dates do not. Negative moves dates earlier."
						/>
					</Section>
				)}

				<Section title="Other Attributes" helper="tags outside the ones listed above">
					<Box sx={{ display: "flex", flexDirection: "column" }}>
						<FormControlLabel
							control={
								<Switch
									checked={options.remove_private_tags}
									onChange={(e) => set("remove_private_tags", e.target.checked)}
								/>
							}
							label="Remove private (vendor) tags"
						/>
						<Typography variant="caption" color="text.secondary" sx={{ ml: 6, mt: -0.75, mb: 1 }}>
							Vendor-private blocks routinely carry patient names and operator IDs that no
							standard profile knows to look for, and they never appear in the tag list above.
						</Typography>

						<FormControlLabel
							control={
								<Switch
									checked={options.remove_curves_and_overlays}
									onChange={(e) => set("remove_curves_and_overlays", e.target.checked)}
								/>
							}
							label="Remove curves and overlay planes"
						/>
						<Typography variant="caption" color="text.secondary" sx={{ ml: 6, mt: -0.75 }}>
							Overlays can hold annotations drawn over the image, including text, outside the
							pixel data the redaction pass inspects.
						</Typography>
					</Box>
				</Section>

				{error && (
					<Alert severity="error" sx={{ mb: 2 }}>
						{error}
					</Alert>
				)}

				{warnings.length > 0 && (
					<Alert severity="warning" sx={{ mb: 2 }}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							{warnings.length === 1
								? "One choice weakens de-identification"
								: `${warnings.length} choices weaken de-identification`}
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
					Paths, the UID crosswalk and the recognised-text report are fixed by the enclave and
					are not configurable — writing either of the latter two beside the output would
					republish the PHI this pipeline exists to remove.
				</Alert>
			</Box>
		</div>
	);
};

export default DicomDeidentify;
