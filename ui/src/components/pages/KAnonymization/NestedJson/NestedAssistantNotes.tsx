import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	Box,
	Chip,
	Table,
	TableBody,
	TableCell,
	TableContainer,
	TableHead,
	TableRow,
	Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import type { NestedSuggestResult } from "@/types/nestedConfigTypes";
import { suggestedTechnique, type NestedTechnique } from "@/utils/nestedJson";

/**
 * What the assistant decided, next to what the form now says.
 *
 * Once the suggestion is in the panels it is just a starting point, so its
 * reasons are kept for reference only — and a field the user has since moved is
 * marked, so nobody reads the assistant's reason as describing their choice.
 */

const LABEL: Record<NestedTechnique, string> = {
	suppress: "Suppressed",
	hashing_with_salt: "Hashed",
	masking: "Masked",
	tokenization: "Tokenized",
	charcloak: "Scrambled",
	encrypt: "Encrypted",
};
const label = (t: NestedTechnique | null) => (t ? LABEL[t] : "Released unchanged");

/** Model intents that remove or transform a value; anything but keep. */
const PROTECTS = (intended: string | undefined) => Boolean(intended) && intended !== "keep" && intended !== "free_text";

/**
 * Paths that read as a person's direct identifier.
 *
 * A backstop, not a classifier. The assistant has released `citizen_details.phone`
 * with its own reason saying "Person phone" and no disagreement to flag, so the
 * intent check above cannot catch it. A name only counts under a parent that
 * names a person, so `current_road_details.name` is not flagged.
 */
const DIRECT_IDENTIFIER = /(^|\.)(phone|mobile|mobile_no|contact_no|email|e_mail|aadhaar|aadhar|pan|pan_no|dob|date_of_birth)$/i;
const PERSON_NAME = /(citizen|person|patient|applicant|complainant|user|owner)[a-z_]*(\[\])?\.(name|full_name|first_name|last_name)$/i;
const looksPersonal = (path: string) => DIRECT_IDENTIFIER.test(path) || PERSON_NAME.test(path);

const mono = { fontFamily: "monospace", fontSize: "0.78rem", wordBreak: "break-all" } as const;

interface Props {
	result: NestedSuggestResult;
	/** What the form currently does to each path; absent means removed by default. */
	current: Record<string, NestedTechnique>;
}

const NestedAssistantNotes = ({ result, current }: Props) => {
	const rows = result.review.map((row) => {
		const suggested = suggestedTechnique(row);
		const now = current[row.path] ?? null;
		return { row, suggested, now, edited: suggested !== now };
	});
	const edited = rows.filter((r) => r.edited);
	// The cases that release data: a field the model itself said to protect, or
	// one that reads as a person's identifier, left with no technique. Shown on
	// top until the user gives it one.
	const keptAgainstIntent = rows.filter((r) => r.now === null && PROTECTS(r.row.model_intended));
	const releasedPersonal = rows.filter(
		(r) => r.now === null && !PROTECTS(r.row.model_intended) && looksPersonal(r.row.path)
	);
	const notable = rows.filter((r) => r.edited || r.row.model_intended);

	return (
		<div className="formComponent">
			{keptAgainstIntent.length > 0 && (
				<Alert severity="error" sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						{keptAgainstIntent.length === 1
							? "1 field is released unchanged although the assistant meant to protect it"
							: `${keptAgainstIntent.length} fields are released unchanged although the assistant meant to protect them`}
					</Typography>
					{keptAgainstIntent.map(({ row }) => (
						<Typography key={row.path} variant="body2">
							<Box component="span" sx={mono}>
								{row.path}
							</Box>{" "}
							— the assistant's review said {row.model_intended}, its config kept it. Give it a
							technique if it should not be released.
						</Typography>
					))}
				</Alert>
			)}

			{releasedPersonal.length > 0 && (
				<Alert severity="warning" sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						{releasedPersonal.length === 1
							? "1 field that looks like a personal identifier is released unchanged"
							: `${releasedPersonal.length} fields that look like personal identifiers are released unchanged`}
					</Typography>
					{releasedPersonal.map(({ row }) => (
						<Typography key={row.path} variant="body2">
							<Box component="span" sx={mono}>
								{row.path}
							</Box>
							{row.reason ? ` — assistant's reason: "${row.reason}"` : ""}
						</Typography>
					))}
					<Typography variant="body2" sx={{ mt: 0.5 }}>
						Check them under Insensitive, and assign a technique to any that should not be released.
					</Typography>
				</Alert>
			)}

			<Accordion disableGutters defaultExpanded={result.flags.length > 0}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography variant="body2" fontWeight={600}>
						Assistant's notes
						<Typography component="span" variant="body2" color="text.secondary">
							{" "}
							— {result.flags.length} to decide
							{edited.length ? `, ${edited.length} field${edited.length === 1 ? "" : "s"} changed since` : ""}
						</Typography>
					</Typography>
				</AccordionSummary>
				<AccordionDetails>
					{result.flags.length > 0 && (
						<Box component="ul" sx={{ m: 0, mb: 2, pl: 2.5 }}>
							{result.flags.map((f, i) => (
								<li key={i}>
									<Typography variant="body2">{f}</Typography>
								</li>
							))}
						</Box>
					)}
					{notable.length > 0 && (
						<TableContainer sx={{ maxHeight: 360, border: 1, borderColor: "divider", borderRadius: 1 }}>
							<Table size="small" stickyHeader>
								<TableHead>
									<TableRow>
										<TableCell>Path</TableCell>
										<TableCell>Suggested</TableCell>
										<TableCell>Now</TableCell>
										<TableCell>Assistant's reason</TableCell>
									</TableRow>
								</TableHead>
								<TableBody>
									{notable.map(({ row, suggested, now, edited: isEdited }) => (
										<TableRow
											key={row.path}
											sx={
												row.model_intended && !isEdited
													? { bgcolor: (t) => alpha(t.palette.warning.main, 0.12) }
													: undefined
											}
										>
											<TableCell sx={mono}>{row.path}</TableCell>
											<TableCell>
												{label(suggested)}
												{row.model_intended && (
													<Typography variant="caption" display="block" color="warning.main">
														Model intended: {row.model_intended}
													</Typography>
												)}
											</TableCell>
											<TableCell>
												{isEdited ? <Chip size="small" label={`${label(now)} (changed)`} /> : label(now)}
											</TableCell>
											<TableCell>
												<Typography variant="body2" color="text.secondary">
													{row.reason}
												</Typography>
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</TableContainer>
					)}
				</AccordionDetails>
			</Accordion>
		</div>
	);
};

export default NestedAssistantNotes;
