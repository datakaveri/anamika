import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
import FreeTextAnonymization from "./FreeTextAnonymization/FreeTextAnonymization";
import { Alert, Box, CardHeader, Chip, IconButton, Tooltip, Typography, useTheme } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";
import SkaldImage from "./SkaldImage/SkaldImage";
import DicomDeidentify from "./DicomDeidentify/DicomDeidentify";
import ConfigEntryButtons from "./ConfigEntryButtons";
import { tierAccent, tierBg, type TierKey } from "./sensitivityTiers";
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
import { getRunBlockers, type RunBlocker } from "@/utils/runValidation";
import { getIncompleteMaskingColumns } from "@/utils/maskingValidation";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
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
	getLocalDatasetFolder,
	getLocalDatasetFormat,
	getLocalDatasetPreviewRows,
} from "@/store/localDataset/localDatasetSlice";
import { hasNestedValues } from "@/utils/nestedJson";
import FhirConfigPanel from "./FhirBundle/FhirConfigPanel";
import {
	DEFAULT_FHIR_SELECTION,
	buildFhirSkaldConfig,
	bundleResourceCounts,
	detectFhirBundleFile,
	type FhirSelection,
} from "@/utils/fhirConfig";
import NestedSuggestDialog from "./NestedJson/NestedSuggestDialog";
import NestedAssistantNotes from "./NestedJson/NestedAssistantNotes";
import { ConfigColumnsContext } from "./configColumns";
import {
	NESTED_TECHNIQUES,
	buildNestedSample,
	currentNestedActions,
	leafPaths,
	nestedResultToForm,
	type NestedTechnique,
} from "@/utils/nestedJson";
import { fieldKey } from "@/utils/fieldKey";
import { fhir_free_text, nested_suggest } from "@/environments/environments";
import { nestedDatasetKey, selectNestedConfig } from "@/store/nestedConfig/nestedConfigSlice";
import type { NestedSuggestResult } from "@/types/nestedConfigTypes";
import type { DataSet as DicomDataSet } from "dicom-parser";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import {
	findDoubleAssignedColumns,
	type ColumnClaimingTechnique,
} from "@/utils/getAvailableColumns";
import {
	getOverrides,
	getLiveOverrides,
	getAutoOpenModal,
	clearAutoOpen,
	getPhase1Result,
	getHierarchies,
} from "@/store/privacyAssistant/privacyAssistantSlice";

/** Technique names as the tabular panels title them. */
const TECHNIQUE_LABEL: Record<ColumnClaimingTechnique, string> = {
	suppress: "Suppression",
	pseudonymize: "Pseudonymization",
	encrypt: "Encryption",
	generalize: "Generalization",
	hashing_with_salt: "Hashing",
	masking: "Masking",
	tokenization: "Tokenization",
	charcloak: "Charcloak",
	free_text_anonymization: "Free-text anonymization",
};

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
	const isDark = useTheme().palette.mode === "dark";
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
	// Nested JSON is configured with the same panels as a CSV, with paths for
	// columns (`[].citizen_details.phone`), and runs SKALD's nested_json mode.
	// Flattening it to columns sent every nested object as "[object Object]".
	// Not for folders yet: the enclave combines a JSON folder's files before SKALD
	// sees them, so paths read from the one sample file would not match.
	const datasetFolder = useSelector(getLocalDatasetFolder);

	// A FHIR Bundle is configured from the data owner's three levels (FHIR
	// anonymisation sheet), not with the technique panels, and runs SKALD's
	// fhir_bundle mode. Checked on the file itself: a Bundle previews as its
	// `entry` list, which looks like any other nested JSON. Single file only:
	// the enclave merges a JSON folder into one document before SKALD runs,
	// which would hide each bundle from SKALD.
	const fhirFile = datasetFormat === "json" && !datasetFolder ? localFileRef.file : null;
	const [fhir, setFhir] = useState<{ file: File; counts: Record<string, number> | null } | null>(null);
	useEffect(() => {
		if (!fhirFile) {
			setFhir(null);
			return;
		}
		let cancelled = false;
		(async () => {
			const ok = await detectFhirBundleFile(fhirFile);
			let counts: Record<string, number> | null = null;
			if (ok && fhirFile.size <= 64 * 1024 * 1024) {
				try {
					counts = bundleResourceCounts(JSON.parse(await fhirFile.text()));
				} catch {
					counts = null;
				}
			}
			if (!cancelled) setFhir(ok ? { file: fhirFile, counts } : null);
		})();
		return () => {
			cancelled = true;
		};
	}, [fhirFile]);
	const isFhir = !!fhir && fhir.file === fhirFile;
	// 2026-11-24: say so when the file was FHIR but not a Bundle and was wrapped into
	// one at pick (utils/fhirDetect.ts): the user uploaded resources, not a Bundle.
	const wrapInfo = isFhir && localFileRef.fhirWrap?.file === fhirFile ? localFileRef.fhirWrap : null;
	const fhirWrapNote = wrapInfo
		? `${wrapInfo.originalName} is ${
				wrapInfo.shape === "ndjson"
					? "FHIR NDJSON"
					: wrapInfo.shape === "array"
					? "a JSON array of FHIR resources"
					: `a single FHIR ${Object.keys(wrapInfo.counts)[0]} resource`
		  }, not a Bundle. Its ${wrapInfo.total.toLocaleString()} resource${
				wrapInfo.total === 1 ? "" : "s"
		  } (${Object.entries(wrapInfo.counts)
				.map(([t, n]) => `${t} ${n}`)
				.join(", ")}) ${
				wrapInfo.total === 1 ? "was" : "were"
		  } placed, unchanged, in a FHIR collection Bundle so the FHIR levels apply; the output is a Bundle.`
		: null;

	// The level choice survives going back to the Data step and returning, for
	// the same file. sessionStorage can be unavailable: it is a convenience.
	const fhirStoreKey = fhirFile ? `fhirSelection:${fhirFile.name}:${fhirFile.size}` : null;
	const [fhirSelection, setFhirSelectionState] = useState<FhirSelection>(DEFAULT_FHIR_SELECTION);
	useEffect(() => {
		if (!fhirStoreKey) return;
		try {
			const saved = sessionStorage.getItem(fhirStoreKey);
			setFhirSelectionState(saved ? { ...DEFAULT_FHIR_SELECTION, ...JSON.parse(saved) } : DEFAULT_FHIR_SELECTION);
		} catch {
			setFhirSelectionState(DEFAULT_FHIR_SELECTION);
		}
	}, [fhirStoreKey]);
	const setFhirSelection = (next: FhirSelection) => {
		setFhirSelectionState(next);
		try {
			if (fhirStoreKey) sessionStorage.setItem(fhirStoreKey, JSON.stringify(next));
		} catch {
			/* private window: the choice just isn't remembered */
		}
	};
	const fhirDataType = (values?.data_type as string | undefined) || "fhir_bundle";
	// Memoised: Summary dispatches its config to the store whenever the object changes.
	const fhirConfig = useMemo(
		() =>
			isFhir
				? buildFhirSkaldConfig({
						dataType: fhirDataType,
						selection: fhirSelection,
						nerFreeText: fhir_free_text.nerEnabled,
					})
				: null,
		[isFhir, fhirDataType, fhirSelection],
	);

	const isNestedJson =
		!isFhir && datasetFormat === "json" && !datasetFolder && hasNestedValues(previewRows as unknown[]);
	const [nestedAssistantOpen, setNestedAssistantOpen] = useState(false);
	const nestedState = useSelector(selectNestedConfig);

	/**
	 * The paths the panels offer, read from exactly the sample the assistant
	 * would be sent, so a manually configured path is spelled the way the
	 * suggestion and the enclave spell it. Computed here rather than asked of the
	 * LLM service, so Manual Config works when that service is down.
	 */
	const [nestedPaths, setNestedPaths] = useState<string[] | null>(null);
	useEffect(() => {
		if (!isNestedJson) return;
		const file = localFileRef.file;
		let cancelled = false;
		const fromPreview = () => leafPaths(previewRows as unknown[]);
		(async () => {
			let paths: string[];
			try {
				if (!file) throw new Error("no file");
				const sample = await buildNestedSample(file, nested_suggest.sampleBytes, nested_suggest.sampleRecords);
				paths = leafPaths(JSON.parse(await sample.file.text()));
			} catch {
				// Too large an object to sample, or no file in this browser: the
				// preview rows are the records, so their paths are the same.
				paths = fromPreview();
			}
			if (!cancelled) setNestedPaths(paths);
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isNestedJson]);
	const [dicomInputImage, setDicomInputImage] = useState<string | null>(null);
	const [dicomInputDataSet, setDicomInputDataSet] = useState<DicomDataSet | null>(null);
	// Opens on the most sensitive tier rather than on nothing: the page's first
	// job is to show what is being removed, and an all-collapsed page reads as
	// though the configuration is empty.
	const [activeSensitivityTier, setActiveSensitivityTier] = useState<TierKey | null>("high");

	/** Whether a tier's panels belong on the page — null means "show them all". */
	const showTier = (key: TierKey) =>
		activeSensitivityTier === null || activeSensitivityTier === key;

	/** Whether the user actually clicked this tier, as opposed to no filter at all. */
	const tierPicked = (key: TierKey) => activeSensitivityTier === key;

	// DICOM has no per-column config; just re-render the uploaded image for review.
	useEffect(() => {
		if (!isDicom || !localFileRef.file) return;
		let cancelled = false;
		localFileRef.file
			.arrayBuffer()
			.then((buf) => {
				if (cancelled) return;
				const parsed = readDicom(buf);
				setDicomInputImage(parsed.imageUrl);
				setDicomInputDataSet(parsed.dataSet);
			})
			.catch(() => {
				if (!cancelled) {
					setDicomInputImage(null);
					setDicomInputDataSet(null);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [isDicom]);

	const isSKALDSelected = values.operations?.includes("SKALD");
	const isARXSelected = values.operations?.includes("k_anonymize");
	const dataType = values?.data_type;

	// Sensitivity tiers for the review page's 3-box summary: same red/orange/
	// yellow gradient the Privacy Assistant uses for its own suggestions
	// (see Phase2View's TECHNIQUE_COLOR), applied here to the columns each
	// technique actually ended up with rather than to the assistant's raw
	// confidence score.
	const suppressColumns: string[] = values?.[dataType]?.suppress ?? [];
	const hashingColumns: string[] = values?.[dataType]?.hashing_with_salt ?? [];
	const encryptColumns: string[] = values?.[dataType]?.encrypt ?? [];
	const maskingColumns: string[] = values?.[dataType]?.masking ?? [];
	const tokenizationColumns: string[] = values?.[dataType]?.tokenization ?? [];
	const charcloakColumns: string[] = values?.[dataType]?.charcloak ?? [];
	const moderateSensitivityColumns = [
		...hashingColumns,
		...encryptColumns,
		...maskingColumns,
		...tokenizationColumns,
		...charcloakColumns,
	];
	const freeTextColumns: string[] = values?.[dataType]?.free_text_anonymization ?? [];
	// Free-text columns sit in the top tier with the suppressed ones: a column is
	// only sent for redaction because it is known to carry identifying
	// information in prose, which is the same judgement that puts a column in the
	// suppress list.
	const highSensitivityColumns = [...suppressColumns, ...freeTextColumns];
	// Nested JSON has no quasi-identifiers: there is no k-anonymity in SKALD's
	// nested mode, so its Indirectly Sensitive card is not shown at all.
	const quasiIdentifierColumns: string[] = isNestedJson ? [] : values?.[dataType]?.quasi_identifiers ?? [];

	// Everything the configuration never names is passed through untouched, and
	// that is worth stating: a column missing from every technique reads as an
	// oversight until you can see it was a decision.
	const touchedColumns = new Set<string>([
		...highSensitivityColumns,
		...moderateSensitivityColumns,
		...quasiIdentifierColumns,
	]);
	const untouchedColumns = (isNestedJson ? nestedPaths ?? [] : datasetColumns).filter(
		(col) => !touchedColumns.has(col)
	);

	/**
	 * The same checks the Run button enforces, attributed to the card that owns
	 * the field.
	 *
	 * Summary lists these at the bottom of the page, which tells the user what
	 * is wrong but not where to fix it — the k and suppression-limit inputs are
	 * three collapsed sections away. Reusing `getRunBlockers` rather than
	 * re-deriving the rules keeps the badge and the button from ever disagreeing.
	 */
	const columnTypes = useSelector(getDatasetColumnTypes);
	const runBlockers = getRunBlockers(values, datasetFormat, columnTypes);
	const incompleteMaskingColumns = getIncompleteMaskingColumns(values, dataType);

	const tierIssues: Record<string, string[]> = { high: [], moderate: [], indirect: [] };
	runBlockers.forEach((blocker: RunBlocker) => {
		// K and the suppression limit are the K-anonymity parameters, which live
		// in the quasi-identifier panel.
		if (blocker.id === "k-missing" || blocker.id === "suppression-limit-missing") {
			tierIssues.indirect.push(blocker.message);
		}
	});
	if (incompleteMaskingColumns.length > 0) {
		tierIssues.moderate.push(
			incompleteMaskingColumns.length === 1
				? `"${incompleteMaskingColumns[0]}" is set to be masked but has no characters or regex rule selected, so nothing would be masked.`
				: `${incompleteMaskingColumns.length} columns are set to be masked but have no characters or regex rule selected: ${incompleteMaskingColumns.join(", ")}.`
		);
	}

	// A nested JSON dataset is configured by field path, not by column.
	const tierUnit = isNestedJson ? "Fields" : "Columns";
	const SENSITIVITY_TIERS = [
		{
			key: "high" as const,
			issues: tierIssues.high,
			label: `Highly Sensitive ${tierUnit}`,
			description: "Detected for removal from the dataset or free-text redaction",
			color: tierAccent("high", isDark),
			background: tierBg("high", isDark),
			columns: highSensitivityColumns,
			hasTechnique: Boolean(
				values.operations?.includes("suppress") ||
					values.operations?.includes("free_text_anonymization")
			),
		},
		{
			key: "moderate" as const,
			issues: tierIssues.moderate,
			label: `Moderately Sensitive ${tierUnit}`,
			description: "Detected for hashing, encryption, masking & tokenisation",
			color: tierAccent("moderate", isDark),
			background: tierBg("moderate", isDark),
			columns: moderateSensitivityColumns,
			hasTechnique: Boolean(
				values.operations?.includes("hashing_with_salt") ||
					values.operations?.includes("encrypt") ||
					values.operations?.includes("masking") ||
					values.operations?.includes("tokenization") ||
					values.operations?.includes("charcloak")
			),
		},
		{
			key: "indirect" as const,
			issues: tierIssues.indirect,
			label: `Indirectly Sensitive ${tierUnit}`,
			description: "Quasi-identifiers, generalised for K-anonymisation",
			color: tierAccent("indirect", isDark),
			background: tierBg("indirect", isDark),
			columns: quasiIdentifierColumns,
			hasTechnique: Boolean(isSKALDSelected),
		},
		{
			key: "insensitive" as const,
			issues: [] as string[],
			label: `Insensitive ${tierUnit}`,
			description: "Released unchanged — no technique applies",
			color: tierAccent("insensitive", isDark),
			background: tierBg("insensitive", isDark),
			columns: untouchedColumns,
			hasTechnique: false,
		},
	];

	// DICOM tag assignment, read back out of the same live-form fields the
	// technique panels write to — so the profile chips describe what is actually
	// configured rather than remembering which chip was last clicked.
	/*
	 * Columns two techniques have both claimed. The selectors prevent this by
	 * hand, but a config restored from a session or applied by the Privacy
	 * Assistant does not go through them. DICOM says this on its own panel
	 * (DicomDeidentify, via findDoubleAssignedTags), so this is the tabular half.
	 */
	const doubleAssignedColumns = Object.entries(
		findDoubleAssignedColumns(values, dataType)
	);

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
		// key_identifier_techniques is an options menu, not an assignment — see
		// Phase2View for why reading it here applied techniques to columns the
		// service had listed as not_anonymized. The buckets below are the decision.
		phase2.suppress.forEach((c) => { colMap[c] = "suppress"; });
		phase2.hashing_with_salt.forEach((c) => { colMap[c] = "hashing_with_salt"; });
		phase2.encrypt.flatMap((e) => Object.keys(e)).forEach((c) => { colMap[c] = "encrypt"; });
		phase2.masking.forEach((m) => { colMap[m.column] = "masking"; });
		phase2.tokenization.forEach((t) => { colMap[t.column] = "tokenization"; });
		phase2.charcloak.forEach((c) => { colMap[c] = "charcloak"; });
		(phase2.free_text_anonymization ?? []).forEach((c) => { colMap[c] = "free_text_anonymization"; });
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
			// A whole-column label with no parameters, so the column list is the
			// whole of it — applySuggestions drops this one for DICOM, which has no
			// free-text redaction to run.
			free_text_anonymization: getCols("free_text_anonymization"),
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
				// Nested JSON's own techniques, and the settings maps that go with them.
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

	if (isFhir && fhirConfig) {
		return (
			<>
				<CardHeader
					title={"FHIR Bundle Anonymisation"}
					subheader={
						"Pick a level from the FHIR anonymisation sheet, then change any element. Resource ids and references are always replaced with pseudonyms."
					}
				/>
				<div className="formComponent">
					{fhirWrapNote && (
						<Alert severity="info" sx={{ mb: 2 }}>
							{fhirWrapNote}
						</Alert>
					)}
					<FhirConfigPanel
						selection={fhirSelection}
						onChange={setFhirSelection}
						resourceCounts={fhir?.counts}
						nerFreeText={fhir_free_text.nerEnabled}
					/>
				</div>
				<Summary prebuiltConfig={fhirConfig} />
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
						dataSet={dicomInputDataSet}
						imageCaption="Uploaded DICOM — rendered locally, never uploaded from the browser"
					/>
				</div>

				{configStage === "choose" && (
				/* Plain div rather than `.formComponent`, so the 860px cap does not
				   squeeze the two wide choice cards. */
				<div>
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

	// ── Nested JSON: the same page, with paths for columns ──────────────────────
	const nestedOps: string[] = Array.isArray(values?.operations) ? values.operations : [];
	const nestedCurrent = currentNestedActions(values?.[dataType], nestedOps);
	const nestedFile = localFileRef.file;
	const nestedResult =
		isNestedJson && nestedFile && nestedState.datasetKey === nestedDatasetKey(nestedFile)
			? nestedState.result
			: null;
	const unusedNested = NESTED_TECHNIQUES.filter((t) => !nestedOps.includes(t));
	const nestedBlockers: RunBlocker[] =
		isNestedJson && !nested_suggest.submitEnabled
			? [
					{
						id: "nested-submit-disabled",
						field: "Nested JSON",
						message:
							"Running nested JSON jobs in the secure environment is switched off (VITE_NESTED_SUBMIT_ENABLED=false).",
					},
			  ]
			: [];
	const NESTED_CHIP_LABEL: Record<NestedTechnique, string> = {
		suppress: "Suppression",
		hashing_with_salt: "Hashing",
		masking: "Masking",
		tokenization: "Tokenization",
		charcloak: "Charcloak",
		encrypt: "Encryption",
	};

	/**
	 * The nested suggestion, written into the panels. Every nested technique
	 * field is replaced, not merged: a field the new suggestion leaves out must
	 * not keep a technique from an earlier run or an earlier manual edit.
	 */
	const applyNestedSuggestion = (result: NestedSuggestResult) => {
		if (!dataType) return;
		const seed = nestedResultToForm(result.review, fieldKey);
		NESTED_TECHNIQUES.forEach((t) => form.change(`${dataType}.${t}`, seed.slice[t] ?? []));
		["masking_params", "encrypt_params"].forEach((m) =>
			form.change(`${dataType}.${m}`, seed.slice[m] ?? {})
		);
		form.change("operations", seed.operations);
		setNestedAssistantOpen(false);
		// A fresh suggestion opens on what it removes, not on whichever card was
		// last picked during an earlier manual pass.
		setActiveSensitivityTier("high");
		showReview();
	};

	return (
		<ConfigColumnsContext.Provider value={isNestedJson ? nestedPaths ?? [] : null}>
			<CardHeader
				title={"Anonymization"}
				subheader={
					configStage === "choose"
						? isNestedJson
							? "Choose how to configure this nested JSON dataset"
							: "Choose how to configure this dataset"
						: isNestedJson
							? "Review and adjust the configuration. Fields are addressed by path, so the same key can be treated differently in different places."
							: "Review and adjust the configuration"
				}
			/>

			{configStage === "choose" && (
				/* Not `.formComponent` — it caps content at 860px and centres it, which
				   would squeeze the two wide choice cards. Same reason the sensitivity
				   boxes below sit in a plain div. */
				<div>
					<ConfigEntryButtons
						onOpenAssistant={() => (isNestedJson ? setNestedAssistantOpen(true) : setAssistantOpen(true))}
						onOpenManual={() => (isNestedJson ? showReview() : setManualConfigOpen(true))}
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

			{isNestedJson && (
				<NestedSuggestDialog
					open={nestedAssistantOpen}
					onClose={() => setNestedAssistantOpen(false)}
					datasetName={dataType ?? ""}
					onApply={applyNestedSuggestion}
				/>
			)}

			{PRIVACY_ASSISTANT_ENABLED && !isNestedJson && (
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

			{/* The explainer alert that used to sit here is gone: each choice card
			    now carries its own description and bullets, so the alert repeated
			    what was already on screen. */}

			{/*
			 * Reachable only by deleting every technique on the review page — the
			 * chooser is where an unconfigured dataset lives.
			 */}
			{configStage === "review" && !hasConfiguredOperations && !isNestedJson && (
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

			{configStage === "review" && !isDicom && doubleAssignedColumns.length > 0 && (
				<Box sx={{ mx: 2, my: 3 }}>
					<Alert severity="warning">
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							{doubleAssignedColumns.length === 1
								? "One column has more than one technique"
								: `${doubleAssignedColumns.length} columns have more than one technique`}
						</Typography>
						<Box component="ul" sx={{ m: 0, pl: 2.5 }}>
							{doubleAssignedColumns.map(([column, techniques]) => (
								<Typography component="li" variant="body2" key={column}>
									<strong>{column}</strong> is assigned to{" "}
									{techniques.map((t) => TECHNIQUE_LABEL[t]).join(" and ")}.{" "}
									{techniques.includes("suppress")
										? "Suppression removes the column entirely, so the other technique would never reach the output."
										: "Only one of them will be applied."}
								</Typography>
							))}
						</Box>
					</Alert>
				</Box>
			)}

			{configStage === "review" && (
				<>
					<br />

					{nestedResult && <NestedAssistantNotes result={nestedResult} current={nestedCurrent} />}

					{/*
					 * Sensitivity summary, same red/orange/yellow gradient the Privacy
					 * Assistant uses for its own suggestions. Clicking a box swaps in
					 * that tier's technique panel(s) below instead of showing every
					 * technique stacked at once.
					 *
					 * Not `.formComponent` — it caps content at 860px and centers it,
					 * which is right for the narrow technique panels below but would
					 * squeeze and re-center these three wide boxes.
					 */}
					<div>
						<Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
							{SENSITIVITY_TIERS.filter((tier) => !(isNestedJson && tier.key === "indirect")).map((tier) => {
								const isActive = activeSensitivityTier === tier.key;
								return (
									<Box
										key={tier.key}
										onClick={() =>
											setActiveSensitivityTier(isActive ? null : tier.key)
										}
										sx={{
											// Basis 0 rather than a wide one: four boxes sized from a
										// 260px starting point overflow the row and wrap, where
										// growing from zero lets them share it evenly.
										flex: "1 1 0",
										minWidth: 220,
											cursor: "pointer",
											borderRadius: "18px",
											/*
											 * Count and tier, centred, and nothing else.
											 *
											 * The description and the first five column chips made each
											 * box a paragraph tall, so the four of them pushed the
											 * technique panels — the part of this page the user came to
											 * edit — off the first screen. What the boxes are for is
											 * picking a tier, and the number plus the name is all that
											 * takes.
											 */
											px: 2,
											py: 1.75,
											textAlign: "center",
											background: tier.background,
											border: `2px solid ${isActive ? tier.color : `${tier.color}40`}`,
											boxShadow: isActive ? `0 6px 18px ${tier.color}33` : "none",
											transition: "transform 0.15s ease, box-shadow 0.15s ease",
											"&:hover": { transform: "translateY(-2px)" },
										}}
									>
										<Box
											sx={{
												display: "flex",
												alignItems: "center",
												justifyContent: "center",
												gap: 0.75,
											}}
										>
											<Typography
												sx={{
													fontSize: "2rem",
													fontWeight: 800,
													lineHeight: 1.1,
													color: tier.color,
												}}
											>
												{tier.columns.length}
											</Typography>
											{/* Names the card the run is blocked on, right next to the
											    count, so the field to fix is findable without reading the
											    summary at the foot of the page first. */}
											{tier.issues.length > 0 && (
												<Tooltip title={tier.issues.join(" ")}>
													<WarningAmberIcon
														fontSize="small"
														sx={{ color: isDark ? "#fbbf24" : "#b45309" }}
														aria-label="Needs attention"
													/>
												</Tooltip>
											)}
										</Box>
										<Typography
											variant="subtitle1"
											fontWeight={700}
											sx={{ color: tier.color }}
										>
											{tier.label}
										</Typography>
									</Box>
								);
							})}
						</Box>
					</div>

					{/*
					 * Nested JSON has no Manual Config dialog: its techniques are added
					 * here, the way the DICOM page does it. Every field starts released
					 * (Insensitive), as on the CSV page.
					 */}
					{isNestedJson && unusedNested.length > 0 && (
						<Box sx={{ mt: 2 }}>
							<Typography variant="caption" color="text.secondary" fontWeight={600} display="block">
								Add a technique
							</Typography>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 0.75 }}>
								{unusedNested.map((t) => (
									<Chip
										key={t}
										label={NESTED_CHIP_LABEL[t]}
										size="small"
										variant="outlined"
										icon={<AddIcon sx={{ fontSize: 16 }} />}
										onClick={() => handleAddTechnique(t)}
									/>
								))}
							</Box>
						</Box>
					)}

					{/*
					 * No box selected means no filter: every configured technique is
					 * on the page at once.
					 *
					 * Deselecting used to leave the page empty below the boxes, which
					 * read as "your configuration is gone" rather than "nothing is
					 * filtered". The "nothing assigned here yet" notes stay tied to an
					 * explicit selection — with the filter off they would stack up as
					 * four messages about techniques the user never chose.
					 */}
					{showTier("high") && (
						<>
							{values.operations?.includes("suppress") && (
								<TechniqueSection operation="suppress" onDelete={handleDeleteTechnique}><Suppression /></TechniqueSection>
							)}
							{values.operations?.includes("free_text_anonymization") && (
								<TechniqueSection operation="free_text_anonymization" onDelete={handleDeleteTechnique}><FreeTextAnonymization /></TechniqueSection>
							)}
							{tierPicked("high") &&
								!values.operations?.includes("suppress") &&
								!values.operations?.includes("free_text_anonymization") && (
									<Alert severity="info" sx={{ mx: 2, my: 2 }}>
										No columns are assigned to suppression or free-text
										redaction yet.
									</Alert>
								)}
						</>
					)}

					{showTier("moderate") && (
						<>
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
							{tierPicked("moderate") &&
								!values.operations?.includes("hashing_with_salt") &&
								!values.operations?.includes("encrypt") &&
								!values.operations?.includes("masking") &&
								!values.operations?.includes("tokenization") &&
								!values.operations?.includes("charcloak") && (
									<Alert severity="info" sx={{ mx: 2, my: 2 }}>
										No columns are assigned to hashing, encryption, masking or
										tokenisation yet.
									</Alert>
								)}
						</>
					)}

					{showTier("indirect") && !isNestedJson &&
						(isSKALDSelected ? (
							<TechniqueSection operation="SKALD" onDelete={handleDeleteTechnique}><SKALD /></TechniqueSection>
						) : (
							tierPicked("indirect") && (
								<Alert severity="info" sx={{ mx: 2, my: 2 }}>
									No quasi-identifiers are configured yet.
								</Alert>
							)
						))}

					{/* Nothing to configure, so this one is only worth the space when
					    the user asked for it by clicking the box. */}
					{tierPicked("insensitive") && (
						<Alert severity="info" sx={{ mx: 2, my: 2 }}>
							{untouchedColumns.length
								? `These ${untouchedColumns.length} ${isNestedJson ? "fields" : "columns"} carry no technique and are released exactly as they arrived: ${untouchedColumns.join(", ")}.`
								: "Every column in this dataset has a technique assigned — nothing is released unchanged."}
							{isNestedJson &&
								" A field that appears only in records beyond the analysed sample is not on this page, so it is removed rather than released."}
						</Alert>
					)}

					{isARXSelected && <ARX />}

					{/* Previous returns to the chooser, so the assistant or Manual Config
					    can be re-run without leaving the step. */}
					<Summary
						onPrevious={() => setConfigStage("choose")}
						nestedPaths={isNestedJson ? nestedPaths ?? [] : undefined}
						extraBlockers={nestedBlockers}
					/>
				</>
			)}
		</ConfigColumnsContext.Provider>
	);
};

export default KAnonymization;
