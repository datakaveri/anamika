import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
import FreeTextAnonymization from "./FreeTextAnonymization/FreeTextAnonymization";
import { Alert, Box, Button, CardHeader, IconButton, Tooltip, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";
import SkaldImage from "./SkaldImage/SkaldImage";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import TuneIcon from "@mui/icons-material/Tune";
import { SuggestConfigResponse } from "@/types/suggestConfigTypes";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import TechniquePreview from "./TechniquePreview";
import PrivacyAssistantModal from "@/pages/PrivacyAssistant/PrivacyAssistantModal";
import ManualConfigModal from "@/pages/PrivacyAssistant/ManualConfigModal";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";
import DicomViewer from "@/components/ReusableComponents/DicomViewer/DicomViewer";
import ImagePreview from "@/components/ReusableComponents/ImagePreview/ImagePreview";
import { readDicom } from "@/utils/dicom";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	getLocalDatasetFormat,
	getLocalDatasetPreviewRows,
} from "@/store/localDataset/localDatasetSlice";
import {
	getOverrides,
	getLiveOverrides,
	getAutoOpenModal,
	clearAutoOpen,
	getPhase1Result,
	getHierarchies,
} from "@/store/privacyAssistant/privacyAssistantSlice";

const TECHNIQUE_TO_OPERATION: Record<string, string> = {
	suppress: "suppress",
	hashing_with_salt: "hashing_with_salt",
	encrypt: "encrypt",
	masking: "masking",
	tokenization: "tokenization",
	charcloak: "charcloak",
	free_text_anonymization: "free_text_anonymization",
	quasi_categorical: "SKALD",
	quasi_numerical: "SKALD",
};

const TechniqueSection = ({
	operation,
	onDelete,
	children,
}: {
	operation: string;
	onDelete: (op: string) => void;
	children: React.ReactNode;
}) => (
	<Box sx={{ position: "relative" }}>
		<Tooltip title="Remove technique">
			<IconButton
				size="small"
				onClick={() => onDelete(operation)}
				sx={{
					position: "absolute",
					top: 14,
					right: 14,
					zIndex: 1,
					color: "text.disabled",
					"&:hover": { color: "error.main", bgcolor: "error.light" },
				}}
			>
				<DeleteOutlineIcon fontSize="small" />
			</IconButton>
		</Tooltip>
		{children}
		{operation !== "masking" && <TechniquePreview operation={operation} />}
	</Box>
);

const KAnonymization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const [assistantOpen, setAssistantOpen] = useState(false);
	const [manualConfigOpen, setManualConfigOpen] = useState(false);
	const dispatch = useDispatch();
	const overrides = useSelector(getOverrides);
	const liveOverrides = useSelector(getLiveOverrides);
	const autoOpenModal = useSelector(getAutoOpenModal);
	const phase1Result = useSelector(getPhase1Result);
	const hierarchies = useSelector(getHierarchies);

	const datasetFormat = useSelector(getLocalDatasetFormat);
	const previewRows = useSelector(getLocalDatasetPreviewRows);
	const isDicom = datasetFormat === "dicom";
	const isImage = datasetFormat === "image";
	const [dicomInputImage, setDicomInputImage] = useState<string | null>(null);

	// DICOM has no per-column config; just re-render the uploaded image for review.
	useEffect(() => {
		if (!isDicom || !localFileRef.file) return;
		let cancelled = false;
		localFileRef.file
			.arrayBuffer()
			.then((buf) => {
				if (!cancelled) setDicomInputImage(readDicom(buf).imageUrl);
			})
			.catch(() => {
				if (!cancelled) setDicomInputImage(null);
			});
		return () => {
			cancelled = true;
		};
	}, [isDicom]);

	const isSKALDSelected = values.operations?.includes("SKALD");
	const isARXSelected = values.operations?.includes("k_anonymize");
	const dataType = values?.data_type;

	// "dp" identifies the flow, not a technique, so it doesn't count as configured.
	const hasConfiguredOperations =
		Array.isArray(values.operations) &&
		values.operations.filter((o: string) => o !== "dp").length > 0;

	// Auto-open modal when navigated here from BlobUrlsStep
	useEffect(() => {
		if (PRIVACY_ASSISTANT_ENABLED && autoOpenModal) {
			setAssistantOpen(true);
			dispatch(clearAutoOpen());
		} else if (autoOpenModal) {
			dispatch(clearAutoOpen());
		}
	}, [autoOpenModal]);

	// When chatbox overrides fire, enable the new operation AND move the column between form fields.
	// Consumes liveOverrides (chat updates from THIS browser session only) — overrides restored
	// from a saved session are reflected via "Apply to Form" and must not silently mutate the form.
	const processedOverrideCount = useRef<number | null>(null);
	useEffect(() => {
		if (processedOverrideCount.current === null) {
			processedOverrideCount.current = liveOverrides.length;
			return;
		}
		const freshOverrides = liveOverrides.slice(processedOverrideCount.current);
		processedOverrideCount.current = liveOverrides.length;
		if (!freshOverrides.length || !dataType) return;
		const currentOps: string[] = Array.isArray(values?.operations) ? values.operations : [];
		const nextOps = [...currentOps];
		let opsChanged = false;

		const simpleFields = ["suppress", "hashing_with_salt", "encrypt", "masking", "tokenization", "charcloak", "free_text_anonymization"];

		freshOverrides.forEach(({ column, new_action }) => {
			// Ensure operation is present
			const op = TECHNIQUE_TO_OPERATION[new_action];
			if (op && !nextOps.includes(op)) {
				nextOps.push(op);
				opsChanged = true;
			}

			// Remove column from all other simple-array technique fields
			simpleFields.forEach((field) => {
				if (field === new_action) return;
				const current: string[] = values?.[dataType]?.[field];
				if (Array.isArray(current) && current.includes(column)) {
					form.change(`${dataType}.${field}`, current.filter((c: string) => c !== column));
				}
			});

			// Remove from SKALD quasi_identifiers if moving away from SKALD
			if (new_action !== "quasi_categorical" && new_action !== "quasi_numerical") {
				const qiCurrent: string[] = values?.[dataType]?.quasi_identifiers;
				if (Array.isArray(qiCurrent) && qiCurrent.includes(column)) {
					const next = qiCurrent.filter((c: string) => c !== column);
					form.change(`${dataType}.quasi_identifiers`, next);
					form.change(`${dataType}.generalize`, next);
				}
			}

			// Add column to target field
			if (new_action === "quasi_categorical" || new_action === "quasi_numerical") {
				const qiCurr: string[] = values?.[dataType]?.quasi_identifiers || [];
				if (!qiCurr.includes(column)) {
					form.change(`${dataType}.quasi_identifiers`, [...qiCurr, column]);
					form.change(`${dataType}.generalize`, [...qiCurr, column]);
				}
			} else if (simpleFields.includes(new_action)) {
				const curr: string[] = values?.[dataType]?.[new_action] || [];
				if (!curr.includes(column)) {
					form.change(`${dataType}.${new_action}`, [...curr, column]);
				}
			}
		});

		if (opsChanged) form.change("operations", nextOps);
	}, [liveOverrides]);

const toArray = (value: unknown): string[] => {
		if (!Array.isArray(value)) return [];
		return value
			.filter((item): item is string => typeof item === "string")
			.map((item) => item.trim())
			.filter(Boolean);
	};

	const toColumnArray = (
		value:
			| unknown
			| Array<
					| string
					| {
							column?: string;
					  }
			  >,
	): string[] => {
		if (!Array.isArray(value)) return [];
		return value
			.map((entry) => {
				if (typeof entry === "string") return entry.trim();
				if (
					entry &&
					typeof entry === "object" &&
					typeof (entry as { column?: unknown }).column === "string"
				) {
					return ((entry as { column: string }).column || "").trim();
				}
				return "";
			})
			.filter(Boolean);
	};

	const mergeUnique = (valuesToMerge: string[][]) =>
		Array.from(new Set(valuesToMerge.flat().filter(Boolean)));

	const parseQuasiIdentifiers = (
		quasiIdentifiers: SuggestConfigResponse["quasi_identifiers"],
	): string[] => {
		if (Array.isArray(quasiIdentifiers)) {
			return mergeUnique([toArray(quasiIdentifiers)]);
		}
		if (!quasiIdentifiers || typeof quasiIdentifiers !== "object") return [];
		const categorical = toColumnArray(quasiIdentifiers.categorical || []);
		const numerical = toColumnArray(quasiIdentifiers.numerical || []);
		return mergeUnique([categorical, numerical]);
	};

	const parseEncryptSuggestions = (
		encrypt: SuggestConfigResponse["encrypt"],
	): { columns: string[]; formatPreservingColumns: string[] } => {
		if (!Array.isArray(encrypt)) return { columns: [], formatPreservingColumns: [] };

		const columns: string[] = [];
		const formatPreservingColumns: string[] = [];

			encrypt.forEach((entry) => {
			if (typeof entry === "string") {
				const column = entry.trim();
				if (column) columns.push(column);
				return;
			}
				if (!entry || typeof entry !== "object") return;
				Object.entries(entry).forEach(([column, options]) => {
					const normalizedColumn = String(column || "").trim();
					if (!normalizedColumn) return;
					columns.push(normalizedColumn);
					const parsedOptions = options as { format_preserving?: boolean } | undefined;
					if (parsedOptions?.format_preserving) {
						formatPreservingColumns.push(normalizedColumn);
					}
				});
			});

		return {
			columns: mergeUnique([columns]),
			formatPreservingColumns: mergeUnique([formatPreservingColumns]),
		};
	};

	const parseMaskingSuggestions = (
		masking: SuggestConfigResponse["masking"],
	): { columns: string[]; params: Record<string, { masking_char?: string; characters_to_mask?: number[]; regex_patterns?: unknown[] }> } => {
		if (!Array.isArray(masking)) return { columns: [], params: {} };
		const columns: string[] = [];
		const params: Record<string, { masking_char?: string; characters_to_mask?: number[]; regex_patterns?: unknown[] }> = {};

		masking.forEach((entry) => {
			if (typeof entry === "string") {
				const column = entry.trim();
				if (column) columns.push(column);
				return;
			}
			const parsedEntry = entry as {
				column?: string;
				masking_char?: string;
				characters_to_mask?: number[];
				regex_patterns?: unknown[];
			} | null;
			if (!parsedEntry || typeof parsedEntry !== "object") return;
			const column = (parsedEntry.column || "").trim();
			if (!column) return;
			columns.push(column);
			const colParams: { masking_char?: string; characters_to_mask?: number[]; regex_patterns?: unknown[] } = {};
			if (parsedEntry.masking_char && String(parsedEntry.masking_char).trim()) {
				colParams.masking_char = String(parsedEntry.masking_char).trim();
			}
			if (Array.isArray(parsedEntry.characters_to_mask) && parsedEntry.characters_to_mask.length > 0) {
				colParams.characters_to_mask = parsedEntry.characters_to_mask.filter((i) => typeof i === "number");
			}
			if (Array.isArray(parsedEntry.regex_patterns) && parsedEntry.regex_patterns.length > 0) {
				colParams.regex_patterns = parsedEntry.regex_patterns;
			}
			if (Object.keys(colParams).length > 0) {
				params[column] = colParams;
			}
		});

		return { columns: mergeUnique([columns]), params };
	};

	const applySuggestions = (response: SuggestConfigResponse) => {
		if (!dataType) return;

		const quasiIdentifiers = mergeUnique([
			parseQuasiIdentifiers(response.quasi_identifiers),
			toArray(response.generalize),
		]);
		const suppress = mergeUnique([
			toArray(response.suppress),
			toArray(response.supress),
		]);
		const hashingWithSalt = mergeUnique([
			toArray(response.hash),
			toArray(response.hashing_with_salt),
		]);
		const parsedEncrypt = parseEncryptSuggestions(response.encrypt);
		const fpeColumns = mergeUnique([
			parsedEncrypt.formatPreservingColumns,
			toArray(response.format_preserving_encrypt),
		]);
		const encryptColumns = mergeUnique([parsedEncrypt.columns, fpeColumns]);
		const parsedMasking = parseMaskingSuggestions(response.masking);
		const tokenizationColumns = toColumnArray(response.tokenization || []);
		const charcloakColumns = toArray(response.charcloak || []);
		const freeTextAnonymizationColumns = toArray(response.free_text_anonymization || []);

		if (quasiIdentifiers.length > 0) {
			form.change(`${dataType}.quasi_identifiers`, quasiIdentifiers);
			form.change(`${dataType}.generalize`, quasiIdentifiers);
		}
		if (suppress.length > 0) {
			form.change(`${dataType}.suppress`, suppress);
		}
		if (hashingWithSalt.length > 0) {
			form.change(`${dataType}.hashing_with_salt`, hashingWithSalt);
		}
		if (encryptColumns.length > 0) {
			form.change(`${dataType}.encrypt`, encryptColumns);
			const fpeSet = new Set(fpeColumns);
			const encryptParams = encryptColumns.reduce((acc, column) => {
				acc[column] = { format_preserving: fpeSet.has(column) };
				return acc;
			}, {} as Record<string, { format_preserving: boolean }>);
			form.change(`${dataType}.encrypt_params`, encryptParams);
		}
		if (parsedMasking.columns.length > 0) {
			form.change(`${dataType}.masking`, parsedMasking.columns);
			Object.entries(parsedMasking.params).forEach(([col, colParams]) => {
				if (colParams.masking_char) {
					form.change(`${dataType}.masking_params.${col}.masking_char`, colParams.masking_char);
				}
				if (colParams.characters_to_mask?.length) {
					form.change(`${dataType}.masking_params.${col}.characters_to_mask`, colParams.characters_to_mask);
				}
				if (colParams.regex_patterns?.length) {
					form.change(`${dataType}.masking_params.${col}.regex_patterns`, colParams.regex_patterns);
				}
			});
		}
		if (tokenizationColumns.length > 0) {
			form.change(`${dataType}.tokenization`, tokenizationColumns);
		}
		if (charcloakColumns.length > 0) {
			form.change(`${dataType}.charcloak`, charcloakColumns);
		}
		if (freeTextAnonymizationColumns.length > 0) {
			form.change(`${dataType}.free_text_anonymization`, freeTextAnonymizationColumns);
		}

		const currentOperations = Array.isArray(values?.operations)
			? values.operations
			: [];
		const nextOperations = [...currentOperations];
		const addOperation = (operation: string) => {
			if (!nextOperations.includes(operation)) {
				nextOperations.push(operation);
			}
		};

		if (suppress.length > 0) addOperation("suppress");
		if (hashingWithSalt.length > 0) addOperation("hashing_with_salt");
		if (encryptColumns.length > 0) addOperation("encrypt");
		if (parsedMasking.columns.length > 0) addOperation("masking");
		if (tokenizationColumns.length > 0) addOperation("tokenization");
		if (charcloakColumns.length > 0) addOperation("charcloak");
		if (freeTextAnonymizationColumns.length > 0) addOperation("free_text_anonymization");
		if (quasiIdentifiers.length > 0) addOperation("SKALD");

		form.change("operations", nextOperations);
	};



	const handleApplyPhase2 = (phase2: Phase2Result) => {
		// Build effective column→technique map with chatbox overrides applied
		const colMap: Record<string, string> = {};
		phase2.suppress.forEach((c) => { colMap[c] = "suppress"; });
		phase2.hashing_with_salt.forEach((c) => { colMap[c] = "hashing_with_salt"; });
		phase2.encrypt.flatMap((e) => Object.keys(e)).forEach((c) => { colMap[c] = "encrypt"; });
		phase2.masking.forEach((m) => { colMap[m.column] = "masking"; });
		phase2.tokenization.forEach((t) => { colMap[t.column] = "tokenization"; });
		phase2.charcloak.forEach((c) => { colMap[c] = "charcloak"; });
		phase2.quasi_identifiers.categorical.forEach((q) => { colMap[q.column] = "quasi_categorical"; });
		phase2.quasi_identifiers.numerical.forEach((q) => { colMap[q.column] = "quasi_numerical"; });
		overrides.forEach((o) => { colMap[o.column] = o.new_action; });

		const getCols = (t: string) => Object.entries(colMap).filter(([, v]) => v === t).map(([c]) => c);

		const effective = {
			suppress: getCols("suppress"),
			hashing_with_salt: getCols("hashing_with_salt"),
			encrypt: getCols("encrypt").map((col) => {
				const orig = phase2.encrypt.find((e) => Object.keys(e).includes(col));
				return orig ?? { [col]: {} };
			}),
			masking: getCols("masking").map((col) => {
				const orig = phase2.masking.find((m) => m.column === col);
				return orig
					? { ...orig, masking_char: orig.masking_char ?? "*" }
					: { column: col, masking_char: "*" };
			}),
			tokenization: getCols("tokenization").map((col) => {
				return phase2.tokenization.find((t) => t.column === col) ?? { column: col, prefix: "TKN", digits: 8 };
			}),
			charcloak: getCols("charcloak"),
			quasi_identifiers: {
				categorical: getCols("quasi_categorical").map((col) => ({ column: col })),
				numerical: getCols("quasi_numerical").map((col) => {
					return phase2.quasi_identifiers.numerical.find((q) => q.column === col) ?? { column: col, type: "range" };
				}),
			},
		};
		applySuggestions(effective as unknown as SuggestConfigResponse);

		// Auto-fill k and suppression_limit from dataset_context (Phase 1 result).
		// Only set when the LLM actually provided them; skip gracefully if absent
		// (e.g. sklearn fallback path where dataset_context is not returned).
		const ctx = phase1Result?.dataset_context;
		if (ctx?.k != null && dataType) {
			form.change(`${dataType}.k_anonymize.k`, ctx.k);
		}
		if (ctx?.suppression_limit != null && dataType) {
			// SKALD expects a decimal fraction (0–1); LLM may return a percentage integer (e.g. 10 → 0.10)
			const sl = ctx.suppression_limit > 1 ? ctx.suppression_limit / 100 : ctx.suppression_limit;
			form.change(`${dataType}.suppression_limit`, sl);
		}

		// Pass categorical_hierarchies as the lattice payload the pipeline expects.
		// SKALD looks these up by LOWERCASED column name, so "BloodGroup" here and
		// "bloodgroup" there never meet: the lookup misses, the column counts as
		// having no hierarchy, and every value generalises straight to "*" at any
		// level above the first. That is what erased BloodGroup on the 12k
		// healthcare run — not suppression, just a ladder with no rungs.
		if (hierarchies.length > 0 && dataType) {
			const hierarchiesPayload: Record<string, Record<string, string[]>> = {};
			hierarchies.forEach((h) => { hierarchiesPayload[h.column.toLowerCase()] = h.lattice; });
			form.change(`${dataType}.categorical_hierarchies`, hierarchiesPayload);
		}
	};

	const handleDeleteTechnique = (operation: string) => {
		const nextOps = (values.operations || []).filter((o: string) => o !== operation);
		form.change("operations", nextOps);
		if (!dataType) return;
		switch (operation) {
			case "suppress":
				form.change(`${dataType}.suppress`, []);
				break;
			case "encrypt":
				form.change(`${dataType}.encrypt`, []);
				form.change(`${dataType}.encrypt_params`, {});
				break;
			case "hashing_with_salt":
				form.change(`${dataType}.hashing_with_salt`, []);
				break;
			case "masking":
				form.change(`${dataType}.masking`, []);
				form.change(`${dataType}.masking_params`, {});
				break;
			case "tokenization":
				form.change(`${dataType}.tokenization`, []);
				break;
			case "charcloak":
				form.change(`${dataType}.charcloak`, []);
				break;
			case "free_text_anonymization":
				form.change(`${dataType}.free_text_anonymization`, []);
				break;
			case "SKALD":
				form.change(`${dataType}.quasi_identifiers`, []);
				form.change(`${dataType}.generalize`, []);
				form.change(`${dataType}.categorical_hierarchies`, {});
				break;
		}
	};


	// Image de-identification has its own configuration panel and no per-column
	// techniques, so it replaces the whole K-anonymisation surface.
	if (isImage) {
		return (
			<>
				<CardHeader
					title={"Image De-identification"}
					subheader={"Number plates, people and camera watermarks are redacted inside the secure enclave"}
				/>
				<div className="formComponent">
					<ImagePreview caption="Selected image — rendered locally, never uploaded from the browser" />
				</div>

				<SkaldImage />

				<Summary />
			</>
		);
	}

	if (isDicom) {
		return (
			<>
				<CardHeader
					title={"DICOM De-identification"}
					subheader={"PHI tags and identifying pixel data are removed inside the secure enclave"}
				/>
				<div className="formComponent">
					<Alert severity="info" sx={{ mb: 2 }}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							No configuration required
						</Typography>
						<Typography variant="body2">
							DICOM files are de-identified by a dedicated enclave application. Review
							the uploaded image and tags below, then click <strong>Run the
							Application</strong> — the file is anonymised inside the TEE and the
							transformed image and tags are shown on the output screen.
						</Typography>
					</Alert>

					<DicomViewer
						imageUrl={dicomInputImage}
						tags={previewRows?.[0] ?? {}}
						imageCaption="Uploaded DICOM — rendered locally, never uploaded from the browser"
					/>
				</div>

				<Summary />
			</>
		);
	}

	return (
		<>
			<CardHeader title={"K-Anonymization"} />
			<div className="formComponent">
				<Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
					{PRIVACY_ASSISTANT_ENABLED && (
						<Box
							sx={{
								position: "relative",
								display: "inline-flex",
								"&::before": {
									content: '""',
									position: "absolute",
									inset: -4,
									borderRadius: "14px",
									background: "linear-gradient(135deg, #4f46e5, #7c3aed, #2563eb)",
									animation: "pa-pulse 2.4s ease-in-out infinite",
									zIndex: 0,
								},
								"@keyframes pa-pulse": {
									"0%, 100%": { opacity: 0.35, transform: "scale(1)" },
									"50%": { opacity: 0.65, transform: "scale(1.06)" },
								},
							}}
						>
							<Button
								variant="contained"
								size="large"
								startIcon={<AutoFixHighIcon sx={{ fontSize: 22 }} />}
								onClick={() => setAssistantOpen(true)}
								sx={{
									position: "relative",
									zIndex: 1,
									px: 3,
									py: 1.25,
									background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
									fontSize: "0.95rem",
									fontWeight: 700,
									borderRadius: "10px",
									boxShadow: "0 4px 20px rgba(79,70,229,0.35)",
									textTransform: "none",
									letterSpacing: 0.2,
									"&:hover": {
										background: "linear-gradient(135deg, #4338ca 0%, #6d28d9 100%)",
										boxShadow: "0 6px 28px rgba(79,70,229,0.5)",
										transform: "translateY(-1px)",
									},
									transition: "all 0.2s ease",
								}}
							>
								Privacy Assistant
							</Button>
						</Box>
					)}

					<Button
						variant="outlined"
						size="large"
						startIcon={<TuneIcon />}
						onClick={() => setManualConfigOpen(true)}
						sx={{
							px: 2.5,
							py: 1.2,
							borderRadius: "10px",
							textTransform: "none",
							fontWeight: 600,
							fontSize: "0.9rem",
							borderColor: "divider",
							color: "text.secondary",
							"&:hover": { borderColor: "primary.main", color: "primary.main" },
						}}
					>
						Manual Config
					</Button>
				</Box>
			</div>

			{PRIVACY_ASSISTANT_ENABLED && (
				<PrivacyAssistantModal
					open={assistantOpen}
					onClose={() => setAssistantOpen(false)}
					onApply={handleApplyPhase2}
				/>
			)}

			<ManualConfigModal
				open={manualConfigOpen}
				onClose={() => setManualConfigOpen(false)}
				onApply={(config) => applySuggestions(config)}
			/>

			{/*
			 * Nothing configured yet: show only the prompt above, not a stack of
			 * empty technique panels. Sections appear — already populated — once
			 * Privacy Assistant or Manual Config has assigned columns.
			 */}
			{!hasConfiguredOperations && (
				<Box sx={{ mx: 2, my: 3 }}>
					<Alert severity="info" icon={<AutoFixHighIcon />}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							Choose how to configure this dataset
						</Typography>
						<Typography variant="body2">
							{PRIVACY_ASSISTANT_ENABLED ? (
								<>
									<strong>Privacy Assistant</strong> scans your dataset and picks the
									appropriate technique for each column automatically.{" "}
									<strong>Manual Config</strong> lets you assign them yourself. Either way,
									the technique settings appear here once columns are assigned.
								</>
							) : (
								<>
									Click <strong>Manual Config</strong> above to assign a technique to each
									column. The technique settings appear here once columns are assigned.
								</>
							)}
						</Typography>
					</Alert>
				</Box>
			)}

			{hasConfiguredOperations && <br />}
			{values.operations?.includes("suppress") && (
				<TechniqueSection operation="suppress" onDelete={handleDeleteTechnique}><Suppression /></TechniqueSection>
			)}

			{values.operations?.includes("encrypt") && (
				<TechniqueSection operation="encrypt" onDelete={handleDeleteTechnique}><Encryption /></TechniqueSection>
			)}

			{values.operations?.includes("hashing_with_salt") && (
				<TechniqueSection operation="hashing_with_salt" onDelete={handleDeleteTechnique}><HashingWithSalt /></TechniqueSection>
			)}

			{values.operations?.includes("masking") && (
				<TechniqueSection operation="masking" onDelete={handleDeleteTechnique}><Masking /></TechniqueSection>
			)}

			{values.operations?.includes("tokenization") && (
				<TechniqueSection operation="tokenization" onDelete={handleDeleteTechnique}><Tokenization /></TechniqueSection>
			)}

			{values.operations?.includes("charcloak") && (
				<TechniqueSection operation="charcloak" onDelete={handleDeleteTechnique}><Charcloak /></TechniqueSection>
			)}

			{values.operations?.includes("free_text_anonymization") && (
				<TechniqueSection operation="free_text_anonymization" onDelete={handleDeleteTechnique}><FreeTextAnonymization /></TechniqueSection>
			)}

			{isARXSelected && <ARX />}

			{isSKALDSelected && (
				<TechniqueSection operation="SKALD" onDelete={handleDeleteTechnique}><SKALD /></TechniqueSection>
			)}

			<Summary />
		</>
	);
};

export default KAnonymization;
