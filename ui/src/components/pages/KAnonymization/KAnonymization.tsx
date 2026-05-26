import { Suppression } from "./Suppression/Suppression";
import Encryption from "./Encryption/Encryption";
import HashingWithSalt from "./HashingWithSalt/HashingWithSalt";
import Masking from "./Masking/Masking";
import Tokenization from "./Tokenization/Tokenization";
import Charcloak from "./Charcloak/Charcloak";
import { Alert, Box, CardHeader, Typography } from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useMemo, useState } from "react";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import ARX from "./ARX/ARX";
import SKALD from "./SKALD/SKALD";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import { suggestConfig } from "@/store/suggestConfig/thunks/suggestConfigThunk";
import { SuggestConfigResponse } from "@/types/suggestConfigTypes";
import { localFileRef } from "@/store/localDataset/localFileRef";
import ReviewNeededPanel, { ReviewAction } from "./ReviewNeededPanel";

const KAnonymization = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const [isSuggesting, setIsSuggesting] = useState(false);
	const [suggestError, setSuggestError] = useState("");
	const [suggestNotes, setSuggestNotes] = useState<string[]>([]);
	const [reviewNeeded, setReviewNeeded] = useState<string[]>([]);

	const isSKALDSelected = values.operations?.includes("SKALD");
	const isARXSelected = values.operations?.includes("k_anonymize");
	const dataType = values?.data_type;

	const suggestionPayload = useMemo(
		() => ({
			...(values?.fetch_url ? { dataset_url: values.fetch_url } : {}),
		}),
		[
			values?.dataset_type,
			values?.fetch_url,
			values?.operations,
		],
	);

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
	): { columns: string[]; params: Record<string, { masking_char?: string }> } => {
		if (!Array.isArray(masking)) return { columns: [], params: {} };
		const columns: string[] = [];
		const params: Record<string, { masking_char?: string }> = {};

			masking.forEach((entry) => {
			if (typeof entry === "string") {
				const column = entry.trim();
				if (column) columns.push(column);
				return;
			}
				const parsedEntry = entry as { column?: string; masking_char?: string } | null;
				if (!parsedEntry || typeof parsedEntry !== "object") return;
				const column = (parsedEntry.column || "").trim();
				if (!column) return;
				columns.push(column);
				if (parsedEntry.masking_char && String(parsedEntry.masking_char).trim()) {
					params[column] = {
						masking_char: String(parsedEntry.masking_char).trim(),
					};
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

		form.change("operations", nextOperations);
	};

	const applyReviewAssignments = (assignments: Record<string, ReviewAction>) => {
		if (!dataType) return;
		const byAction: Record<ReviewAction, string[]> = {
			suppress: [], encrypt: [], encrypt_fpe: [], hash: [],
			mask: [], tokenize: [], charcloak: [],
			quasi_categorical: [], quasi_numerical: [], ignore: [],
		};
		Object.entries(assignments).forEach(([col, action]) => byAction[action].push(col));

		const mergeInto = (field: string, cols: string[]) => {
			if (!cols.length) return;
			const existing: string[] = values?.[dataType]?.[field] || [];
			form.change(`${dataType}.${field}`, mergeUnique([existing, cols]));
		};
		const addOp = (op: string) => {
			const ops: string[] = Array.isArray(values?.operations) ? [...values.operations] : [];
			if (!ops.includes(op)) form.change("operations", [...ops, op]);
		};

		if (byAction.suppress.length) { mergeInto("suppress", byAction.suppress); addOp("suppress"); }
		if (byAction.hash.length) { mergeInto("hashing_with_salt", byAction.hash); addOp("hashing_with_salt"); }
		if (byAction.mask.length) { mergeInto("masking", byAction.mask); addOp("masking"); }
		if (byAction.tokenize.length) { mergeInto("tokenization", byAction.tokenize); addOp("tokenization"); }
		if (byAction.charcloak.length) { mergeInto("charcloak", byAction.charcloak); addOp("charcloak"); }

		const allEncrypt = mergeUnique([byAction.encrypt, byAction.encrypt_fpe]);
		if (allEncrypt.length) {
			mergeInto("encrypt", allEncrypt);
			const existingParams: Record<string, { format_preserving: boolean }> =
				values?.[dataType]?.encrypt_params || {};
			const fpeSet = new Set(byAction.encrypt_fpe);
			const newParams = allEncrypt.reduce((acc, col) => {
				acc[col] = { format_preserving: fpeSet.has(col) };
				return acc;
			}, {} as Record<string, { format_preserving: boolean }>);
			form.change(`${dataType}.encrypt_params`, { ...existingParams, ...newParams });
			addOp("encrypt");
		}

		const allQI = mergeUnique([byAction.quasi_categorical, byAction.quasi_numerical]);
		if (allQI.length) {
			mergeInto("quasi_identifiers", allQI);
			mergeInto("generalize", allQI);
		}
	};

	const handleSuggestConfig = async () => {
		if (!dataType) {
			setSuggestError("Please select a dataset before generating suggestions.");
			return;
		}
		const payload = localFileRef.file ?? (values?.fetch_url ? suggestionPayload : null);
		if (!payload) {
			setSuggestError("Please upload a dataset or enter a dataset URL before generating suggestions.");
			return;
		}
		setIsSuggesting(true);
		setSuggestError("");
		setSuggestNotes([]);
		setReviewNeeded([]);
		try {
			const response = await suggestConfig(payload);
			applySuggestions(response);
			if (Array.isArray(response.notes)) {
				setSuggestNotes(response.notes);
			} else if (typeof response.notes === "string" && response.notes.trim()) {
				setSuggestNotes([response.notes.trim()]);
			}
			if (Array.isArray(response.review_needed) && response.review_needed.length > 0) {
				setReviewNeeded(response.review_needed);
			}
		} catch (_error) {
			setSuggestError("Unable to generate suggestions. Please try again.");
		} finally {
			setIsSuggesting(false);
		}
	};

	return (
		<>
			<CardHeader title={"K-Anonymization"} />
			<div className="formComponent">
				<Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
					<CustomButton
						onClick={handleSuggestConfig}
						startIcon={<AutoFixHighIcon />}
						disabled={isSuggesting}
						color="#2563eb"
					>
						{isSuggesting ? "Suggesting..." : "Suggest Config"}
					</CustomButton>
				</Box>
				{suggestError && (
					<Alert severity="error" sx={{ mt: 2 }}>
						{suggestError}
					</Alert>
				)}
				{suggestNotes.length > 0 && (
					<Box sx={{ mt: 2 }}>
						<Typography variant="subtitle2" sx={{ mb: 1 }}>
							Suggestion Notes
						</Typography>
						<Box component="ul" sx={{ m: 0, pl: 2 }}>
							{suggestNotes.map((note, idx) => (
								<Box component="li" key={`${note}-${idx}`}>
									<Typography variant="body2">{note}</Typography>
								</Box>
							))}
						</Box>
					</Box>
				)}
				{reviewNeeded.length > 0 && (
					<ReviewNeededPanel
						columns={reviewNeeded}
						onApply={applyReviewAssignments}
					/>
				)}
			</div>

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
