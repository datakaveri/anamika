import { useEffect, useMemo, useState } from "react";
import type dicomParser from "dicom-parser";
import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Box,
	Chip,
	TextField,
	Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
	CONFIGURABLE_TAGS,
	describePixelEncoding,
	listAllTags,
	type DicomTagEntry,
	type TagLookup,
} from "@/utils/dicom";
import { loadDicomDictionary } from "@/utils/dicomDictionary";

/**
 * Sections, by the group of a top-level tag. Nested items stay with the sequence
 * that holds them, so a PatientID inside a request sequence is read in context.
 */
const SECTIONS: { label: string; match: (group: number) => boolean }[] = [
	{ label: "File meta — how the file is encoded", match: (g) => g === 0x0002 },
	{ label: "Patient", match: (g) => g === 0x0010 },
	{
		label: "Study, series and request",
		match: (g) => [0x0008, 0x0020, 0x0032, 0x0038, 0x0040].includes(g),
	},
	{ label: "Acquisition and equipment", match: (g) => g === 0x0018 },
	{
		label: "Image and pixels",
		match: (g) => g === 0x0028 || g === 0x7fe0 || (g >= 0x6000 && g <= 0x60ff),
	},
	{ label: "Private (vendor) — always deleted by the secure environment", match: (g) => g % 2 === 1 },
	{ label: "Other", match: () => true },
];

const COMPRESSION_LABEL = {
	none: "uncompressed",
	lossless: "compressed, lossless",
	lossy: "compressed, lossy",
	unknown: "encoding not recognised",
} as const;

const formatTag = (tag: string) =>
	`(${tag.slice(0, 4).toUpperCase()},${tag.slice(4).toUpperCase()})`;

/** Top-level entries with their nested items attached, so they group as one. */
function toBlocks(entries: DicomTagEntry[]): DicomTagEntry[][] {
	const blocks: DicomTagEntry[][] = [];
	entries.forEach((entry) => {
		if (entry.depth === 0 || blocks.length === 0) blocks.push([entry]);
		else blocks[blocks.length - 1].push(entry);
	});
	return blocks;
}

export interface AllDicomTagsProps {
	dataSet: dicomParser.DataSet;
}

/**
 * Every tag in the file, read-only.
 *
 * The tag table above it only lists the tags a technique can act on. This is
 * the rest — file meta (where the transfer syntax says whether the pixels are
 * compressed), private vendor tags, sequences and their items — so a user can
 * check what the file really carries rather than trusting a filtered view.
 * Nothing here is sent anywhere or becomes configurable.
 */
const AllDicomTags = ({ dataSet }: AllDicomTagsProps) => {
	const [expanded, setExpanded] = useState(false);
	const [lookup, setLookup] = useState<TagLookup | undefined>(undefined);
	const [query, setQuery] = useState("");

	const encoding = useMemo(() => describePixelEncoding(dataSet), [dataSet]);

	// The dictionary is ~190 KB; fetch it the first time someone opens the list.
	useEffect(() => {
		if (!expanded || lookup) return;
		let cancelled = false;
		loadDicomDictionary()
			.then((l) => {
				if (!cancelled) setLookup(() => l);
			})
			.catch(() => {
				// Names are a convenience; the tags, VRs and values still show.
			});
		return () => {
			cancelled = true;
		};
	}, [expanded, lookup]);

	const entries = useMemo(
		() => (expanded ? listAllTags(dataSet, lookup) : []),
		[dataSet, lookup, expanded]
	);
	const topLevelCount = useMemo(
		() => Object.keys(dataSet.elements).length,
		[dataSet]
	);

	const sections = useMemo(() => {
		const q = query.trim().toLowerCase();
		const blocks = toBlocks(entries).filter(
			(block) =>
				!q ||
				block.some(
					(e) =>
						formatTag(e.tag).toLowerCase().includes(q) ||
						e.tag.includes(q) ||
						(e.keyword ?? "").toLowerCase().includes(q) ||
						e.value.toLowerCase().includes(q)
				)
		);
		const grouped = SECTIONS.map((section) => ({ label: section.label, blocks: [] as DicomTagEntry[][] }));
		blocks.forEach((block) => {
			const group = parseInt(block[0].tag.slice(0, 4), 16);
			grouped[SECTIONS.findIndex((section) => section.match(group))].blocks.push(block);
		});
		return grouped;
	}, [entries, query]);

	return (
		<Box sx={{ mt: 1.5 }}>
			<Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
				Pixel encoding: <strong>{encoding.name}</strong> — {COMPRESSION_LABEL[encoding.compression]}{" "}
				<Box component="span" sx={{ fontFamily: "monospace" }}>
					({encoding.transferSyntax})
				</Box>
				{encoding.everLossy && (
					<>
						{" "}
						· marked as lossy-compressed at some point (0028,2110)
					</>
				)}
			</Typography>

			<Accordion
				expanded={expanded}
				onChange={(_, open) => setExpanded(open)}
				disableGutters
				elevation={0}
				sx={{ border: "1px solid", borderColor: "divider", borderRadius: "12px", "&:before": { display: "none" } }}
			>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography variant="body2" fontWeight={600}>
						All tags in this file ({topLevelCount})
					</Typography>
				</AccordionSummary>
				<AccordionDetails sx={{ pt: 0 }}>
					<Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
						Read-only. Tags marked <em>identifying</em> are ones the DICOM standard's
						de-identification profile (PS3.15 Annex E) acts on; those can be assigned a
						technique in the configuration below.
					</Typography>
					<TextField
						size="small"
						fullWidth
						placeholder="Filter by tag, keyword or value"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						sx={{ mb: 1.5 }}
					/>
					{sections
						.filter((section) => section.blocks.length > 0)
						.map((section) => (
							<Box key={section.label} sx={{ mb: 2 }}>
								<Typography variant="caption" fontWeight={700} color="text.secondary" component="div" sx={{ mb: 0.5 }}>
									{section.label}
								</Typography>
								<Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: "8px", overflow: "hidden" }}>
									{section.blocks.flat().map((entry, i) => (
										<TagRow key={`${entry.tag}-${i}`} entry={entry} striped={i % 2 === 1} />
									))}
								</Box>
							</Box>
						))}
					{query.trim() && sections.every((s) => s.blocks.length === 0) && (
						<Typography variant="body2" color="text.secondary">
							No tag matches “{query}”.
						</Typography>
					)}
				</AccordionDetails>
			</Accordion>
		</Box>
	);
};

const TagRow = ({ entry, striped }: { entry: DicomTagEntry; striped: boolean }) => {
	const isItem = entry.tag === "";
	const identifying = Boolean(entry.tag && CONFIGURABLE_TAGS[entry.tag]?.action);
	return (
		<Box
			sx={{
				display: "flex",
				gap: 1.5,
				px: 1.5,
				py: 0.5,
				pl: 1.5 + entry.depth * 1.5,
				bgcolor: striped ? "action.hover" : "transparent",
				alignItems: "baseline",
			}}
		>
			{isItem ? (
				<Typography variant="caption" color="text.secondary" fontStyle="italic">
					{entry.value}
				</Typography>
			) : (
				<>
					<Typography variant="caption" sx={{ flex: "0 0 92px", fontFamily: "monospace", color: "text.secondary" }}>
						{formatTag(entry.tag)}
					</Typography>
					<Typography
						variant="caption"
						sx={{ flex: "0 0 38%", fontWeight: 600, wordBreak: "break-word", color: "text.secondary" }}
					>
						{entry.keyword ?? (entry.isPrivate ? "Private tag" : "Unknown tag")}
						{entry.vr && (
							<Box component="span" sx={{ fontWeight: 400, ml: 0.75, opacity: 0.7 }}>
								{entry.vr}
							</Box>
						)}
						{identifying && (
							<Chip label="identifying" size="small" variant="outlined" color="warning" sx={{ ml: 0.75, height: 18, fontSize: "0.65rem" }} />
						)}
					</Typography>
					<Typography variant="caption" sx={{ flex: 1, fontFamily: "monospace", wordBreak: "break-word" }}>
						{entry.value.length > 240 ? `${entry.value.slice(0, 240)}…` : entry.value}
					</Typography>
				</>
			)}
		</Box>
	);
};

export default AllDicomTags;
