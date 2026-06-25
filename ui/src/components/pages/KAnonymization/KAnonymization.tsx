import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
import { Alert, Box, Button, CardHeader, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import { SuggestConfigResponse } from "@/types/suggestConfigTypes";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import PrivacyAssistantModal from "@/pages/PrivacyAssistant/PrivacyAssistantModal";
import {
	getOverrides,
	getAutoOpenModal,
	clearAutoOpen,
} from "@/store/privacyAssistant/privacyAssistantSlice";

const TECHNIQUE_TO_OPERATION: Record<string, string> = {
	suppress: "suppress",
	hashing_with_salt: "hashing_with_salt",
	encrypt: "encrypt",
	masking: "masking",
	tokenization: "tokenization",
	charcloak: "charcloak",
	quasi_categorical: "SKALD",
	quasi_numerical: "SKALD",
};

const KAnonymization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const [assistantOpen, setAssistantOpen] = useState(false);
	const dispatch = useDispatch();
	const overrides = useSelector(getOverrides);
	const autoOpenModal = useSelector(getAutoOpenModal);

	const isSKALDSelected = values.operations?.includes("SKALD");
	const isARXSelected = values.operations?.includes("k_anonymize");
	const dataType = values?.data_type;

	// Auto-open modal when navigated here from BlobUrlsStep
	useEffect(() => {
		if (autoOpenModal) {
			setAssistantOpen(true);
			dispatch(clearAutoOpen());
		}
	}, [autoOpenModal]);

	// When chatbox overrides add a new technique, enable that section
	useEffect(() => {
		if (!overrides.length || !dataType) return;
		const currentOps: string[] = Array.isArray(values?.operations) ? values.operations : [];
		const nextOps = [...currentOps];
		let changed = false;
		overrides.forEach(({ new_action }) => {
			const op = TECHNIQUE_TO_OPERATION[new_action];
			if (op && !nextOps.includes(op)) {
				nextOps.push(op);
				changed = true;
			}
		});
		if (changed) form.change("operations", nextOps);
	}, [overrides]);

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
			if (Object.keys(parsedMasking.params).length > 0) {
				form.change(`${dataType}.masking_params`, parsedMasking.params);
			}
		}
		if (tokenizationColumns.length > 0) {
			form.change(`${dataType}.tokenization`, tokenizationColumns);
		}
		if (charcloakColumns.length > 0) {
			form.change(`${dataType}.charcloak`, charcloakColumns);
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
				return phase2.masking.find((m) => m.column === col) ?? { column: col, masking_char: "*" };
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
	};

	return (
		<>
			<CardHeader title={"K-Anonymization"} />
			<div className="formComponent">
				<Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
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
				</Box>
			</div>

			<PrivacyAssistantModal
				open={assistantOpen}
				onClose={() => setAssistantOpen(false)}
				onApply={handleApplyPhase2}
			/>

			{/* Empty state — no operations selected yet */}
			{(!values.operations || values.operations.filter((o: string) => o !== "dp").length === 0) && (
				<Box sx={{ mx: 2, my: 3 }}>
					<Alert severity="info" icon={<AutoFixHighIcon />}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							No operations configured yet
						</Typography>
						<Typography variant="body2">
							Click <strong>Privacy Assistant</strong> above to scan your dataset — it will automatically
							select and configure the appropriate privacy operations. You can also add extra operations
							via the chat after the analysis completes.
						</Typography>
					</Alert>
				</Box>
			)}

			<br />
			{values.operations?.includes("suppress") && <Suppression />}

			{values.operations?.includes("encrypt") && <Encryption />}

			{values.operations?.includes("hashing_with_salt") && (
				<HashingWithSalt />
			)}

			{values.operations?.includes("masking") && <Masking />}

			{values.operations?.includes("tokenization") && <Tokenization />}

			{values.operations?.includes("charcloak") && <Charcloak />}

			{isARXSelected && <ARX />}

			{isSKALDSelected && <SKALD />}

			<Summary />
		</>
	);
};

export default KAnonymization;
