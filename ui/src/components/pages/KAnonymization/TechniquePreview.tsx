import { useContext } from "react";
import { useSelector } from "react-redux";
import { valuesAtPath } from "@/utils/nestedJson";
import { Box, Chip, Typography } from "@mui/material";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import { FormValuesContext } from "@/components/pages";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";

// ─── Technique simulations (deterministic — no Math.random, stable across renders) ───

// Hash (deterministic simulation — not real SHA-256 but looks identical)
function hashSim(s: string): string {
	const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
	for (let i = 0; i < s.length; i++) {
		const j = i % 8;
		h[j] = Math.imul(h[j] ^ s.charCodeAt(i), 0x9e3779b9 + i);
		h[j] ^= h[j] >>> 16;
	}
	return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

function maskFn(key: string, v: string): string {
	if (key === "email" && v.includes("@")) {
		const [l, d] = v.split("@");
		return l.slice(0, 2) + "●●●●@●●●●." + d.split(".").pop();
	}
	if (key === "phone") return v.slice(0, 2) + "●●●●●●" + v.slice(-2);
	if (key === "name") return v.split(" ").map((w) => w[0] + "●".repeat(Math.max(w.length - 1, 2))).join(" ");
	if (key === "address" && v.includes(",")) {
		const p = v.split(",");
		return p[0].slice(0, 3) + "●●●●●," + p.slice(-1)[0];
	}
	const k = Math.max(2, Math.floor(v.length * 0.2));
	return v.slice(0, k) + "●".repeat(Math.max(v.length - k * 2, 3)) + v.slice(-k);
}

function fpeFn(key: string, v: string): string {
	const a = "abcdefghijklmnopqrstuvwxyz", d = "0123456789";
	const seed = (v.split("").reduce((s, c) => s + c.charCodeAt(0), 7) % 13) + 4;
	const sc = (c: string, i: number) => {
		if (c.match(/[a-z]/)) return a[(a.indexOf(c) + seed + i) % 26];
		if (c.match(/[A-Z]/)) return a[(a.indexOf(c.toLowerCase()) + seed + i) % 26].toUpperCase();
		if (c.match(/\d/)) return d[(d.indexOf(c) + seed + i) % 10];
		return c;
	};
	if (key === "email" && v.includes("@")) {
		const [l, dom] = v.split("@"), p = dom.split(".");
		return (
			l.split("").map(sc).join("") +
			"@" +
			p[0].split("").map((c, i) => sc(c, i + 7)).join("") +
			"." +
			p.slice(1).join(".")
		);
	}
	return v.split("").map(sc).join("");
}

const _tok: Record<string, string> = {};
const _tpool = ["7F2A9B3C", "E4D18A05", "3C8F2B71", "A9D4E612", "5B3F8C2A", "D12E9B40"];
let _ti = 0;
function tokenizeFn(v: string): string {
	if (!_tok[v]) _tok[v] = "TKN-" + _tpool[_ti++ % _tpool.length];
	return _tok[v];
}

function generalizeFn(key: string, v: string): string {
	if (key === "age") {
		const n = parseInt(v);
		if (!isNaN(n)) return n < 18 ? "[0–18)" : n < 30 ? "[18–30)" : n < 45 ? "[30–45)" : n < 60 ? "[45–60)" : "[60+]";
	}
	if (key === "income") {
		const n = parseInt(v);
		if (!isNaN(n)) {
			const lo = Math.floor(n / 20000) * 20000;
			return `[${lo.toLocaleString()} – ${(lo + 20000).toLocaleString()})`;
		}
	}
	if (key === "dob") {
		const yr = parseInt(v.split("-")[0]);
		if (!isNaN(yr) && yr > 1000) return `${Math.floor(yr / 10) * 10}s`;
	}
	// Generic numeric → range bucket; categorical → generalised
	const n = parseFloat(v.replace(/,/g, ""));
	if (!isNaN(n) && isFinite(n)) {
		const magnitude = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.abs(n) || 1))));
		const lo = Math.floor(n / magnitude) * magnitude;
		return `[${lo}–${lo + magnitude})`;
	}
	return "*";
}

// Charcloak: every character is substituted within its class — letters become
// different letters, digits different digits, symbols different symbols.
// Seeded from the value so the preview is stable across renders.
function cloakFn(v: string): string {
	const upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
	const lower = "abcdefghijklmnopqrstuvwxyz";
	const digits = "0123456789";
	const symbols = "!@#$%^&*~?";
	const seed = v.split("").reduce((s, c) => s + c.charCodeAt(0), 11);
	const pick = (pool: string, c: string, i: number) => {
		const idx = (seed + i * 7 + c.charCodeAt(0)) % pool.length;
		const ch = pool[idx];
		// never map a character to itself — cloaked output must look different
		return ch === c ? pool[(idx + 1) % pool.length] : ch;
	};
	return v
		.split("")
		.map((c, i) => {
			if (/[A-Z]/.test(c)) return pick(upper, c, i);
			if (/[a-z]/.test(c)) return pick(lower, c, i);
			if (/[0-9]/.test(c)) return pick(digits, c, i);
			if (/\s/.test(c)) return c;
			return pick(symbols, c, i);
		})
		.join("");
}

function redactFn(v: string): string {
	return v
		.replace(/\b(Dr|Mr|Mrs|Ms)\.?\s+[A-Z][a-z]+(\s+[A-Z][a-z]+)?/g, "*")
		.replace(/\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/g, "*")
		.replace(/\b\d+[,\s]+[A-Z][a-zA-Z\s]*(Road|Street|Nagar|Colony|Marg)\b/gi, "*");
}

// Infer a semantic key from the column name so mask/fpe/generalize pick the right shape
function inferKey(column: string): string {
	const c = column.toLowerCase();
	if (/mail/.test(c)) return "email";
	if (/phone|mobile|tel|contact/.test(c)) return "phone";
	if (/addr/.test(c)) return "address";
	if (/name|hof/.test(c)) return "name";
	if (/age/.test(c)) return "age";
	if (/income|salary|wage/.test(c)) return "income";
	if (/dob|birth/.test(c)) return "dob";
	return c;
}

// Master dispatcher — operation names match the pipeline's form fields
function applyTechnique(column: string, value: string, operation: string): string {
	const v = String(value);
	const key = inferKey(column);
	switch (operation) {
		case "suppress": return "[SUPPRESSED]";
		case "hashing_with_salt": return hashSim("salt::" + v);
		case "encrypt": return fpeFn(key, v);
		case "masking": return maskFn(key, v);
		case "tokenization": return tokenizeFn(v);
		case "charcloak": return cloakFn(v);
		case "SKALD": return generalizeFn(key, v);
		case "redact": return redactFn(v);
		case "free_text_anonymization": return redactFn(v);
		default: return v;
	}
}

function getColumnsForOperation(operation: string, values: any, dataType: string): string[] {
	if (!dataType || !values?.[dataType]) return [];
	const dt = values[dataType];
	switch (operation) {
		case "suppress": return Array.isArray(dt.suppress) ? dt.suppress : [];
		case "encrypt": return Array.isArray(dt.encrypt) ? dt.encrypt : [];
		case "hashing_with_salt": return Array.isArray(dt.hashing_with_salt) ? dt.hashing_with_salt : [];
		case "tokenization": return Array.isArray(dt.tokenization) ? dt.tokenization : [];
		case "charcloak": return Array.isArray(dt.charcloak) ? dt.charcloak : [];
		case "SKALD": return Array.isArray(dt.quasi_identifiers) ? dt.quasi_identifiers : [];
		case "free_text_anonymization":
			return Array.isArray(dt.free_text_anonymization) ? dt.free_text_anonymization : [];
		default: return [];
	}
}

const MAX_PREVIEW_COLS = 3;

interface TechniquePreviewProps {
	operation: string;
}

const TechniquePreview = ({ operation }: TechniquePreviewProps) => {
	const values = useContext(FormValuesContext);
	const sampleRows = useSelector(getLocalDatasetPreviewRows) as Record<string, unknown>[];

	const dataType: string = values?.data_type ?? "";
	const columns = getColumnsForOperation(operation, values, dataType).slice(0, MAX_PREVIEW_COLS);

	if (!columns.length || !sampleRows.length) return null;

	// A nested JSON column is a path into the record, so read through it; for a
	// CSV column this is just r[col].
	const cell = (r: Record<string, unknown>, col: string) => {
		const found = valuesAtPath([r], col).find((v) => v !== null && v !== undefined && String(v).trim());
		return String(found ?? "").trim();
	};

	const sampleRow = sampleRows.find((r) => columns.some((col) => cell(r, col).length > 0)) ?? sampleRows[0];

	const pairs = columns
		.map((col) => {
			const raw = cell(sampleRow, col);
			if (!raw) return null;
			return { col, raw, transformed: applyTechnique(col, raw, operation) };
		})
		.filter(Boolean) as { col: string; raw: string; transformed: string }[];

	if (!pairs.length) return null;

	return (
		<Box
			sx={{
				// Match the centered .formComponent card so the preview's left edge
				// lines up with the technique section above it
				maxWidth: 860,
				mx: "auto",
				mb: 2,
				mt: -0.5,
				px: 2,
				py: 1.25,
				bgcolor: "action.hover",
				borderRadius: 1.5,
				display: "flex",
				flexWrap: "wrap",
				alignItems: "center",
				gap: 1.5,
			}}
		>
			<Typography variant="body2" color="text.secondary" fontWeight={600} sx={{ mr: 0.5, flexShrink: 0 }}>
				Preview:
			</Typography>
			{pairs.map(({ col, raw, transformed }) => (
				<Box key={col} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
					<Typography
						variant="body2"
						sx={{ fontWeight: 600, color: "text.secondary", fontSize: "0.78rem", flexShrink: 0 }}
					>
						{col}
					</Typography>
					<Chip
						label={raw}
						size="small"
						variant="outlined"
						sx={{
							fontSize: "0.75rem",
							height: 24,
							maxWidth: 150,
							"& .MuiChip-label": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
						}}
					/>
					<ArrowForwardIcon sx={{ fontSize: 14, color: "text.disabled", flexShrink: 0 }} />
					<Chip
						label={transformed}
						size="small"
						color="primary"
						sx={{
							fontSize: "0.75rem",
							height: 24,
							maxWidth: 180,
							"& .MuiChip-label": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
						}}
					/>
				</Box>
			))}
		</Box>
	);
};

export default TechniquePreview;
