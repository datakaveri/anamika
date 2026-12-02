import { useContext, useEffect } from "react";
import {
	Alert,
	Box,
	Chip,
	FormControlLabel,
	Radio,
	RadioGroup,
	Typography,
} from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import {
	FIXED_METHOD_BY_CLASS,
	REDACTION_CLASSES,
	SKALD_IMAGE_DEFAULTS,
	type RedactionClass,
} from "@/types/skaldImageTypes";
import {
	readSkaldImageState,
	validateSkaldImageConfig,
} from "@/utils/skaldImageConfig";
import "../SKALD/SKALD.scss";

interface MethodOption {
	value: string;
	label: string;
	helper?: string;
}

/**
 * Human-facing labels for the user-selectable methods. The labels are display
 * strings; the values are the enclave contract, so "blackout" is emitted as
 * "black" and "greyout" as "grey".
 *
 * The two classes have different option sets because the enclave has two
 * separate maskers: `mask_mode` (plates) offers pixelate, `human_mask_mode`
 * (people) does not.
 */
const METHODS_BY_CLASS: Partial<Record<RedactionClass, MethodOption[]>> = {
	license_plate: [
		{ value: "black", label: "blackout" },
		{ value: "blur", label: "blur" },
		{ value: "pixelate", label: "pixelate" },
	],
	person: [
		{ value: "blur", label: "blur" },
		{ value: "black", label: "blackout" },
		{ value: "grey", label: "greyout" },
	],
};

/** Which form field each class's method selection writes to. */
type MethodField = "plate_method" | "human_method";
const METHOD_FIELD_BY_CLASS: Partial<Record<RedactionClass, MethodField>> = {
	license_plate: "plate_method",
	person: "human_method",
};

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

const SkaldImage = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const dataType = values?.data_type;
	const base = `${dataType}.skald_image`;
	const state = readSkaldImageState(values?.[dataType]?.skald_image);
	const error = validateSkaldImageConfig(state);

	// Seed the defaults once so the emitted config is complete even if the user
	// accepts everything without touching a control.
	useEffect(() => {
		if (!dataType) return;
		if (!values?.[dataType]?.skald_image) {
			form.change(base, { ...SKALD_IMAGE_DEFAULTS });
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [dataType]);

	const set = (key: string, value: unknown) => form.change(`${base}.${key}`, value);

	const toggleClass = (cls: RedactionClass) => {
		const next = state.classes.includes(cls)
			? state.classes.filter((c) => c !== cls)
			: [...state.classes, cls];
		set("classes", next);
	};

	return (
		<div className="formComponent">

			<Box sx={{ mt: 2 }}>
				<Section title="PII Redaction" helper="select classes to redact">
					<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
						{REDACTION_CLASSES.map((cls) => {
							const selected = state.classes.includes(cls);
							return (
								<Chip
									key={cls}
									label={cls}
									onClick={() => toggleClass(cls)}
									color={selected ? "primary" : "default"}
									variant={selected ? "filled" : "outlined"}
								/>
							);
						})}
					</Box>
					{error && (
						<Alert severity="error" sx={{ mt: 1.5 }}>
							{error}
						</Alert>
					)}
				</Section>

				<Section title="Redaction Method" helper="select method per class">
					{state.classes.length === 0 && (
						<Typography variant="body2" color="text.secondary">
							Select at least one class above.
						</Typography>
					)}

					{state.classes.map((cls) => {
						const fixed = FIXED_METHOD_BY_CLASS[cls];
						const field = METHOD_FIELD_BY_CLASS[cls];
						return (
							<Box
								key={cls}
								sx={{
									display: "flex",
									alignItems: "center",
									gap: 2,
									flexWrap: "wrap",
									py: 0.75,
									borderBottom: "1px solid",
									borderColor: "divider",
									"&:last-of-type": { borderBottom: "none" },
								}}
							>
								<Typography
									variant="body2"
									sx={{ minWidth: 170 }}
								>
									{cls}
								</Typography>

								{fixed ? (
									// Fixed by the model — rendered so the user can see what happens,
									// but not presented as a choice they have.
									<RadioGroup row value={fixed}>
										<FormControlLabel
											value={fixed}
											control={<Radio size="small" />}
											disabled
											label={
												<Typography variant="body2">
													{fixed}
												</Typography>
											}
										/>
									</RadioGroup>
								) : (
									<RadioGroup
										row
										value={field ? state[field] : ""}
										onChange={(e) => field && set(field, e.target.value)}
									>
										{(METHODS_BY_CLASS[cls] ?? []).map((m) => (
											<FormControlLabel
												key={m.value}
												value={m.value}
												control={<Radio size="small" />}
												label={
													<Box>
														<Typography variant="body2">
															{m.label}
														</Typography>
														{m.helper && (
															<Typography variant="caption" color="warning.main">
																{m.helper}
															</Typography>
														)}
													</Box>
												}
											/>
										))}
									</RadioGroup>
								)}
							</Box>
						);
					})}
				</Section>

				<Section title="Metadata Policy" helper="select metadata handling">
					<RadioGroup
						value={state.metadata}
						onChange={(e) => set("metadata", e.target.value)}
					>
						<FormControlLabel
							value="strip_all"
							control={<Radio size="small" />}
							label={
								<Typography variant="body2">
									strip_all
								</Typography>
							}
						/>
						<FormControlLabel
							value="keep_gps"
							control={<Radio size="small" />}
							label={
								<Box>
									<Typography variant="body2">
										keep_gps
									</Typography>
									<Typography variant="caption" color="text.secondary">
										removes all EXIF except the GPS position (location stays
										in the file)
									</Typography>
								</Box>
							}
						/>
						<FormControlLabel
							value="preserve_geo"
							control={<Radio size="small" />}
							label={
								<Box>
									<Typography variant="body2">
										preserve_geo
									</Typography>
									<Typography variant="caption" color="warning.main">
										keeps the ENTIRE EXIF block, not just GPS - camera serial,
										timestamps and owner tags survive
									</Typography>
								</Box>
							}
						/>
					</RadioGroup>
				</Section>

				<Section title="Output Geometry" helper="select output dimensions">
					<RadioGroup
						value={state.geometry}
						onChange={(e) => set("geometry", e.target.value)}
					>
						<FormControlLabel
							value="preserve"
							control={<Radio size="small" />}
							label={
								<Typography variant="body2">
									preserve
								</Typography>
							}
						/>
						<FormControlLabel
							value="normalise"
							control={<Radio size="small" />}
							label={
								<Box>
									<Typography variant="body2">
										normalise
									</Typography>
									<Typography variant="caption" color="text.secondary">
										rescales to 1920x1080 / 1280x720 / 640x480 by sharpness score; does
										not preserve aspect ratio
									</Typography>
								</Box>
							}
						/>
					</RadioGroup>
				</Section>
			</Box>
		</div>
	);
};

export default SkaldImage;
