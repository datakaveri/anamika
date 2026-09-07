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
import ConfigEntryButtons from "./ConfigEntryButtons";
import { TECHNIQUE_INFO } from "./techniqueInfo";
import { planChatOverrides } from "@/utils/applyChatOverrides";
import {
	setSnackbarMessage,
	setSnackbarOpen,
	setSnackbarSeverity,
} from "@/store/snackbar/snackbarSlice";
import {
	DICOM_TECHNIQUES,
	isSelectableTag,
	type DicomProfileName,
	type DicomTechnique,
} from "@/types/dicomTypes";
import {
	matchingProfile,
	readTagTechniques,
	seedMaskingParams,
	seedProfile,
} from "@/utils/dicomConfig";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import AddIcon from "@mui/icons-material/Add";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { SuggestConfigResponse } from "@/types/suggestConfigTypes";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import TechniquePreview from "./TechniquePreview";
import PrivacyAssistantModal from "@/pages/PrivacyAssistant/PrivacyAssistantModal";
import ManualConfigModal from "@/pages/PrivacyAssistant/ManualConfigModal";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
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
};

const DICOM_PROFILE_OPTIONS: { value: DicomProfileName; label: string; helper: string }[] = [
	{
		value: "basic",
		label: "Basic",
		helper:
			"Remove every identifying tag. Safest, and least useful downstream.",
	},
	{
		value: "safe",
		label: "Research-safe",
		helper:
			"De-identified but still analysable: patient and accession IDs hashed so records still join, birth date masked down to its year, everything else removed.",
	},
];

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
	/**
	 * @param advance false when the caller is the load-time safety seed rather
	 *   than a user clicking a chip. Seeding Basic on load must not skip the
	 *   chooser — the user would never see that Privacy Assistant, Manual Config
	 *   or a different profile were options.
	 */
	const applyDicomProfile = (profile: DicomProfileName, { advance = true } = {}) => {
		if (!dataType) return;
		const seeded = seedProfile(profile, dicomTags);
		const operations = ["dicom_deidentify"];
		(Object.entries(seeded) as [DicomTechnique, string[]][]).forEach(([technique, tags]) => {
			form.change(`${dataType}.${technique}`, tags);
			if (tags.length > 0) operations.push(technique);
		});
		// Masking does nothing without character positions, so a profile that
		// assigns it has to supply them or it would seed a technique that passes
		// the value straight through.
		form.change(`${dataType}.masking_params`, seedMaskingParams(profile, dicomTags));
		form.change("operations", operations);
		if (advance) showReview();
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
		applyDicomProfile("basic", { advance: false });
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

	/**
	 * Which of this step's two views is showing.
	 *
	 * "choose"  pick how to configure — Privacy Assistant, Manual Config, or (for
	 *           DICOM) a profile. Nothing else on screen.
	 * "review"  the resulting config, as editable technique panels, plus Summary.
	 *           The entry buttons are gone: the choice has been made, and leaving
	 *           them under a filled-in config invited re-running the assistant on
	 *           top of edits the user had just made by hand.
	 *
	 * A view rather than a wizard step, deliberately. The step numbers in
	 * SwitchComponent are hardcoded in about eight places — `incrementByAmount(5)`
	 * / `(6)` / `(7)`, the DP branch's offsets, Settings at 11, Run History at 12,
	 * history output at 13 — so inserting one would renumber attestation, output
	 * and both history pages. Two views inside one step is the same thing to the
	 * user and touches none of that.
	 *
	 * Initialised from whether a config already exists, so arriving with one —
	 * from a pre-configured sample, or by stepping back from attestation — lands
	 * on the config instead of asking a question that has already been answered.
	 */
	const [configStage, setConfigStage] = useState<"choose" | "review">(() =>
		Array.isArray(values?.operations) &&
		values.operations.filter((o: string) => o !== "dp").length > 0
			? "review"
			: "choose",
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

	/**
	 * Apply chat overrides to the live form.
	 *
	 * The work is in planChatOverrides, which is pure and tested — see the defect
	 * list in its header for what this used to get wrong. Two things stay here
	 * because they are about React rather than about the config:
	 *
	 *  - The processed count starts at 0, not at whatever liveOverrides held when
	 *    this component mounted. The chat panel is mounted globally (Router.tsx),
	 *    so a user can apply an update from any page; seeding the ref on mount
	 *    threw away every update queued while the config step was unmounted.
	 *    `liveOverrides` is already emptied on session restore, so starting from
	 *    zero cannot replay a restored session's history.
	 *  - Each field is written exactly once, from the finished plan, rather than
	 *    inside a loop reading a stale `values`.
	 */
	const processedOverrideCount = useRef(0);
	useEffect(() => {
		const fresh = liveOverrides.slice(processedOverrideCount.current);
		if (!fresh.length || !dataType) return;
		processedOverrideCount.current = liveOverrides.length;

		const plan = planChatOverrides(
			values?.[dataType],
			values?.operations,
			fresh,
			(previewRows?.[0] as Record<string, unknown>) ?? {}
		);

		Object.entries(plan.fieldChanges).forEach(([field, value]) => {
			form.change(`${dataType}.${field}`, value);
		});
		if (plan.nextOperations) {
			form.change("operations", plan.nextOperations);
		}

		// Say so rather than leaving the user to notice. An assistant that replies
		// "done" while nothing moved is worse than one that admits it could not.
		if (plan.unknownActions.length > 0) {
			const list = plan.unknownActions.map((a) => `${a.column} → ${a.action}`).join(", ");
			dispatch(setSnackbarMessage(`No technique here matches: ${list}. Nothing was changed.`));
			dispatch(setSnackbarSeverity("warning"));
			dispatch(setSnackbarOpen(true));
		} else if (plan.seededMasking.length > 0) {
			const list = plan.seededMasking.join(", ");
			dispatch(
				setSnackbarMessage(
					`Masking ${list} — default characters were chosen for you. Check them in the Masking panel.`
				)
			);
			dispatch(setSnackbarSeverity("info"));
			dispatch(setSnackbarOpen(true));
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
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
		// Skipped for DICOM: the application has no free-text redaction, and the
		// alternative — deleting the whole description — is not a substitution to
		// make on the user's behalf, since it takes the clinical text with it.
		// Writing the field anyway would look configured and do nothing.
		if (freeTextAnonymizationColumns.length > 0 && !isDicom) {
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
		if (freeTextAnonymizationColumns.length > 0 && !isDicom) {
			addOperation("free_text_anonymization");
		}
		// For DICOM there is no k-anonymisation to do — one file is one record — and
		// no generalisation technique to redirect a quasi-identifier suggestion
		// into, so it is dropped rather than turned into a SKALD panel that cannot
		// work on a single-record file. The assistant's other suggestions still
		// apply; the user can assign these tags a technique by hand.
		if (quasiIdentifiers.length > 0 && !isDicom) addOperation("SKALD");

		form.change("operations", nextOperations);
	};



	/**
	 * Applying a configuration is what moves the user on.
	 *
	 * Wrapped rather than called at each site so the three producers — assistant,
	 * manual config, DICOM profile — cannot drift on this.
	 */
	const showReview = () => setConfigStage("review");

	/**
	 * Leave this step backwards.
	 *
	 * Summary used to be the only thing on the page with a Previous, and it is no
	 * longer rendered on the chooser — so without this the chooser would be a dead
	 * end for anyone who wanted to change their data selection. Same target
	 * Summary's Previous had: the DP flow jumps to its own level selector, every
	 * other flow steps back one.
	 */
	const goToPreviousStep = () => {
		if (values?.operations?.includes("dp")) {
			dispatch(incrementByAmount(6));
		} else {
			dispatch(decrement());
		}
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

		showReview();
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
					subheader={"Number plates, people and camera watermarks are redacted inside the secure environment"}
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
					subheader={"PHI tags and identifying pixel data are removed inside the secure environment"}
				/>
				<div className="formComponent">
					<DicomViewer
						imageUrl={dicomInputImage}
						tags={previewRows?.[0] ?? {}}
						imageCaption="Uploaded DICOM — rendered locally, never uploaded from the browser"
					/>
				</div>

				{configStage === "choose" && (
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

					{/*
					 * Continue is how a user with an already-seeded config gets to it
					 * without re-picking a profile — the Basic seed runs on load, so
					 * there is something to review before they have clicked anything.
					 */}
					<Box sx={{ mt: 3, display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
						<CustomButton onClick={goToPreviousStep} startIcon={<ArrowBackIcon />}>
							Previous
						</CustomButton>
						<CustomButton
							onClick={showReview}
							endIcon={<ArrowForwardIcon />}
							disabled={!hasConfiguredOperations}
						>
							Continue to configuration
						</CustomButton>
						{!hasConfiguredOperations && (
							<Typography variant="caption" color="text.secondary">
								Pick a profile, or run the assistant, to continue.
							</Typography>
						)}
					</Box>
				</div>
				)}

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
					onApply={(config) => {
						applySuggestions(config);
						showReview();
					}}
				/>

				{configStage === "review" && !hasConfiguredOperations && (
					<Box sx={{ mx: 2, my: 3 }}>
						<Alert severity="warning" icon={<AutoFixHighIcon />}>
							<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
								No tag has a technique assigned
							</Typography>
							<Typography variant="body2">
								This file would be written out with every tag intact. Add a technique below,
								or click <strong>Previous</strong> to start again from a profile
								{PRIVACY_ASSISTANT_ENABLED ? " or the Privacy Assistant" : " or Manual Config"}.
							</Typography>
						</Alert>
					</Box>
				)}

				{configStage === "review" && (
					<>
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

						{/* Editing lives with the panels, not with the chooser. */}
						{unusedDicomTechniques.length > 0 && (
							<div className="formComponent">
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
							</div>
						)}

						<DicomDeidentify />

						{/* Previous returns to the chooser, so a profile or the assistant
						    can be re-run without losing the step. */}
						<Summary onPrevious={() => setConfigStage("choose")} />
					</>
				)}
			</>
		);
	}

	return (
		<>
			<CardHeader
				title={"K-Anonymization"}
				subheader={
					configStage === "choose"
						? "Choose how to configure this dataset"
						: "Review and adjust the configuration"
				}
			/>

			{configStage === "choose" && (
				<div className="formComponent">
					<ConfigEntryButtons
						onOpenAssistant={() => setAssistantOpen(true)}
						onOpenManual={() => setManualConfigOpen(true)}
					/>

					<Box sx={{ mt: 3, display: "flex", gap: 2, flexWrap: "wrap" }}>
						<CustomButton onClick={goToPreviousStep} startIcon={<ArrowBackIcon />}>
							Previous
						</CustomButton>
						{/* A config can already exist — a pre-configured sample sets one at
						    the Data step — so offer the way through without re-generating. */}
						{hasConfiguredOperations && (
							<CustomButton onClick={showReview} endIcon={<ArrowForwardIcon />}>
								Continue to configuration
							</CustomButton>
						)}
					</Box>
				</div>
			)}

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
				onApply={(config) => {
					applySuggestions(config);
					showReview();
				}}
			/>

			{configStage === "choose" && (
				<Box sx={{ mx: 2, my: 3 }}>
					<Alert severity="info" icon={<AutoFixHighIcon />}>
						<Typography variant="body2">
							{PRIVACY_ASSISTANT_ENABLED ? (
								<>
									<strong>Privacy Assistant</strong> scans your dataset and picks the
									appropriate technique for each column automatically.{" "}
									<strong>Manual Config</strong> lets you assign them yourself. Either way
									you land on the next page, where every technique can be adjusted before
									the run.
								</>
							) : (
								<>
									Click <strong>Manual Config</strong> to assign a technique to each column.
									You then land on the next page, where every technique can be adjusted
									before the run.
								</>
							)}
						</Typography>
					</Alert>
				</Box>
			)}

			{/*
			 * Reachable only by deleting every technique on the review page — the
			 * chooser is where an unconfigured dataset lives.
			 */}
			{configStage === "review" && !hasConfiguredOperations && (
				<Box sx={{ mx: 2, my: 3 }}>
					<Alert severity="warning" icon={<AutoFixHighIcon />}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							No column has a technique assigned
						</Typography>
						<Typography variant="body2">
							This dataset would be released unchanged. Click <strong>Previous</strong> to
							generate a configuration again.
						</Typography>
					</Alert>
				</Box>
			)}

			{configStage === "review" && (
				<>
					<br />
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

					{/* Previous returns to the chooser, so the assistant or Manual Config
					    can be re-run without leaving the step. */}
					<Summary onPrevious={() => setConfigStage("choose")} />
				</>
			)}
		</>
	);
};

export default KAnonymization;
