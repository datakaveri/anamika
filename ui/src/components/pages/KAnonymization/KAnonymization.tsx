import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
import FreeTextAnonymization from "./FreeTextAnonymization/FreeTextAnonymization";
import { Alert, Box, CardHeader, Chip, IconButton, Tooltip, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";
import SkaldImage from "./SkaldImage/SkaldImage";
import DicomDeidentify from "./DicomDeidentify/DicomDeidentify";
import DicomTagTechnique from "./DicomTechniques/DicomTagTechnique";
import ConfigEntryButtons from "./ConfigEntryButtons";
import { TECHNIQUE_INFO } from "./techniqueInfo";
import {
	DATE_TAGS,
	DICOM_TECHNIQUES,
	UID_TAGS,
	isSelectableTag,
	type DicomProfileName,
	type DicomTechnique,
} from "@/types/dicomTypes";
import { matchingProfile, readTagTechniques, seedProfile } from "@/utils/dicomConfig";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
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
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import {
	getOverrides,
	getLiveOverrides,
	getAutoOpenModal,
	clearAutoOpen,
	getPhase1Result,
	getHierarchies,
} from "@/store/privacyAssistant/privacyAssistantSlice";

/** Panel headings, reused for the "add a technique" chips. */
const DICOM_TECHNIQUE_LABEL: Record<DicomTechnique, string> = {
	suppress: "Remove",
	hashing_with_salt: "Hash",
	encrypt: "Encrypt",
	masking: "Mask",
	tokenization: "Tokenise",
	charcloak: "Charcloak",
	free_text_anonymization: "Redact free text",
	generalize: "Generalise",
	date_shift: "Shift dates",
	uid_remap: "Remap UIDs",
};

const DICOM_PROFILE_OPTIONS: { value: DicomProfileName; label: string; helper: string }[] = [
	{
		value: "basic",
		label: "Basic",
		helper:
			"PS3.15 Annex E — remove every identifying tag and regenerate the UIDs. Safest, and least useful downstream.",
	},
	{
		value: "safe",
		label: "Research-safe",
		helper:
			"De-identified but still analysable: hashed IDs that still join, coarsened age and birth date, shifted study dates, descriptions redacted in place.",
	},
];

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
	const datasetColumns = useSelector(getDatasetColumns);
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

	// DICOM tag assignment, read back out of the same live-form fields the
	// technique panels write to — so the profile chips describe what is actually
	// configured rather than remembering which chip was last clicked.
	const dicomTags = datasetColumns.filter(isSelectableTag);
	const dicomTagTechniques = isDicom ? readTagTechniques(values?.[dataType]) : {};
	const dicomProfile: DicomProfileName | "custom" = isDicom
		? matchingProfile(dicomTagTechniques, dicomTags)
		: "custom";

	/**
	 * Fill every technique field from a named profile.
	 *
	 * A seed, not a mode: it writes the same fields the panels edit, so the user
	 * carries on from there and the chip flips to "custom" the moment they change
	 * anything. Techniques the profile does not use are cleared, or a half-applied
	 * previous profile would survive underneath this one.
	 */
	const applyDicomProfile = (profile: DicomProfileName) => {
		if (!dataType) return;
		const seeded = seedProfile(profile, dicomTags);
		const operations = ["dicom_deidentify"];
		(Object.entries(seeded) as [DicomTechnique, string[]][]).forEach(([technique, tags]) => {
			form.change(`${dataType}.${technique}`, tags);
			if (tags.length > 0) operations.push(technique);
		});
		form.change("operations", operations);
	};

	/**
	 * Seed the Basic profile the first time a DICOM file reaches this page.
	 *
	 * The tabular page opens with nothing assigned, correctly — there is no
	 * sensible default for arbitrary columns. DICOM is the opposite case: PS3.15
	 * Annex E is a standard default, and it is exactly what the enclave applied
	 * before this page existed. Leaving the fields empty would mean a user who
	 * clicks straight through gets a file with `tag_actions: {}` and no
	 * de-identification at all — a silent regression against the fixed config this
	 * replaced.
	 *
	 * Seeded once per dataset and only when nothing is assigned, so it never
	 * fights a user who has cleared a technique on purpose or come back from a
	 * later step.
	 */
	const seededForRef = useRef<string | null>(null);
	useEffect(() => {
		if (!isDicom || !dataType || dicomTags.length === 0) return;
		if (seededForRef.current === dataType) return;
		seededForRef.current = dataType;
		if (Object.keys(dicomTagTechniques).length > 0) return;
		applyDicomProfile("basic");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isDicom, dataType, dicomTags.length]);

	/**
	 * Add a technique's panel so tags can be assigned to it.
	 *
	 * A panel only renders when its operation is in `operations`, which is fine
	 * for the tabular flow where the assistant or Manual Config always sets them.
	 * For DICOM it left two techniques unreachable: pick Basic (which uses
	 * suppress and uid_remap), then decide you would rather shift the study dates
	 * than delete them, and there is no date_shift panel and no way to summon one.
	 * The delete icon on each section has always been able to take a technique
	 * away; this is the other half of that.
	 */
	const handleAddTechnique = (operation: string) => {
		const current: string[] = Array.isArray(values?.operations) ? values.operations : [];
		if (current.includes(operation)) return;
		form.change("operations", [...current, operation]);
	};

	const unusedDicomTechniques = DICOM_TECHNIQUES.filter(
		(technique) => !(values?.operations ?? []).includes(technique)
	);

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
		// For DICOM there is no k-anonymisation to do — one file is one record — so
		// a quasi-identifier suggestion means "coarsen this value", which is the
		// generalize technique. applySuggestions already wrote the tags into
		// `${dataType}.generalize`; this just opens the right panel for them.
		if (quasiIdentifiers.length > 0) addOperation(isDicom ? "generalize" : "SKALD");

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
			default:
				// The DICOM-only techniques (generalize / date_shift / uid_remap) hold
				// a plain tag array and nothing else, so clearing the field is the
				// whole job — no params object to reset alongside it. Note that
				// `generalize` reaches the SKALD case above in the tabular flow, where
				// it is the quasi-identifier list rather than a technique of its own.
				if ((DICOM_TECHNIQUES as readonly string[]).includes(operation)) {
					form.change(`${dataType}.${operation}`, []);
				}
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
					<DicomViewer
						imageUrl={dicomInputImage}
						tags={previewRows?.[0] ?? {}}
						imageCaption="Uploaded DICOM — rendered locally, never uploaded from the browser"
					/>
				</div>

				<div className="formComponent">
					<ConfigEntryButtons
						onOpenAssistant={() => setAssistantOpen(true)}
						onOpenManual={() => setManualConfigOpen(true)}
					/>

					<Box sx={{ mt: 2.5 }}>
						<Typography variant="caption" color="text.secondary" fontWeight={600} display="block">
							Or start from a profile
						</Typography>
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.75 }}>
							{DICOM_PROFILE_OPTIONS.map((option) => (
								<Tooltip key={option.value} title={option.helper} placement="top">
									<Chip
										label={option.label}
										onClick={() => applyDicomProfile(option.value)}
										color={dicomProfile === option.value ? "primary" : "default"}
										variant={dicomProfile === option.value ? "filled" : "outlined"}
									/>
								</Tooltip>
							))}
						</Box>
						<Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
							{DICOM_PROFILE_OPTIONS.find((o) => o.value === dicomProfile)?.helper ??
								"Your own assignment — matches no profile."}
						</Typography>
					</Box>

					{unusedDicomTechniques.length > 0 && (
						<Box sx={{ mt: 2.5 }}>
							<Typography variant="caption" color="text.secondary" fontWeight={600} display="block">
								Add a technique
							</Typography>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 0.75 }}>
								{unusedDicomTechniques.map((technique) => (
									<Tooltip key={technique} title={TECHNIQUE_INFO[technique] ?? ""} placement="top">
										<Chip
											label={DICOM_TECHNIQUE_LABEL[technique]}
											size="small"
											variant="outlined"
											icon={<AddIcon sx={{ fontSize: 16 }} />}
											onClick={() => handleAddTechnique(technique)}
										/>
									</Tooltip>
								))}
							</Box>
						</Box>
					)}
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
				 * Same rule as the tabular page: no technique assigned yet means the
				 * prompt above and nothing else, rather than ten empty panels.
				 */}
				{!hasConfiguredOperations && (
					<Box sx={{ mx: 2, my: 3 }}>
						<Alert severity="warning" icon={<AutoFixHighIcon />}>
							<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
								No tag has a technique assigned
							</Typography>
							<Typography variant="body2">
								This file would be written out with every tag intact. Pick a{" "}
								<strong>profile</strong> above to start from a standard policy
								{PRIVACY_ASSISTANT_ENABLED ? (
									<>
										, let <strong>Privacy Assistant</strong> read the tags and their values and
										choose for you, or use <strong>Manual Config</strong> to assign them yourself
									</>
								) : (
									<>, or use <strong>Manual Config</strong> to assign them yourself</>
								)}
								. The technique settings appear here once tags are assigned.
							</Typography>
						</Alert>
					</Box>
				)}

				{hasConfiguredOperations && <br />}

				{/*
				 * The tabular technique panels, unmodified. They read their options
				 * from `datasetColumns`, which for a DICOM dataset is the tag list —
				 * `dicomToRow` produces a row keyed by tag keyword, so a tag and a
				 * column are the same thing to every one of these.
				 */}
				{values.operations?.includes("suppress") && (
					<TechniqueSection operation="suppress" onDelete={handleDeleteTechnique}><Suppression /></TechniqueSection>
				)}

				{values.operations?.includes("hashing_with_salt") && (
					<TechniqueSection operation="hashing_with_salt" onDelete={handleDeleteTechnique}><HashingWithSalt /></TechniqueSection>
				)}

				{values.operations?.includes("encrypt") && (
					<TechniqueSection operation="encrypt" onDelete={handleDeleteTechnique}><Encryption /></TechniqueSection>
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

				{/* DICOM-only: no tabular equivalent, so no panel to reuse. */}
				{values.operations?.includes("generalize") && (
					<TechniqueSection operation="generalize" onDelete={handleDeleteTechnique}>
						<DicomTagTechnique
							technique="generalize"
							heading="Generalisation"
							label="Tags to coarsen"
						/>
					</TechniqueSection>
				)}

				{values.operations?.includes("date_shift") && (
					<TechniqueSection operation="date_shift" onDelete={handleDeleteTechnique}>
						<DicomTagTechnique
							technique="date_shift"
							heading="Date Shift"
							label="Dates to shift"
							only={DATE_TAGS}
							emptyNote="This file carries none of the date tags a shift can be applied to."
						/>
					</TechniqueSection>
				)}

				{values.operations?.includes("uid_remap") && (
					<TechniqueSection operation="uid_remap" onDelete={handleDeleteTechnique}>
						<DicomTagTechnique
							technique="uid_remap"
							heading="UID Remapping"
							label="UIDs to regenerate"
							only={UID_TAGS}
							emptyNote="This file carries no study, series or SOP instance UID."
						/>
					</TechniqueSection>
				)}

				<DicomDeidentify />

				<Summary />
			</>
		);
	}

	return (
		<>
			<CardHeader title={"K-Anonymization"} />
			<div className="formComponent">
				<ConfigEntryButtons
					onOpenAssistant={() => setAssistantOpen(true)}
					onOpenManual={() => setManualConfigOpen(true)}
				/>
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
