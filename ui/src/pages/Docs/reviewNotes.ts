/**
 * Review notes in the user guide are blockquotes that open with "**To review".
 * They are for whoever is checking the wording, and some describe open problems,
 * so a production build removes them from the Markdown before it is bundled
 * (see docsReviewNotes in vite.config.ts). Hiding them at render time would
 * not be enough: the raw text would still ship in the JavaScript.
 *
 * Kept free of Vite and browser APIs so vite.config.ts can import it.
 */

export const REVIEW_NOTE_PREFIX = "To review";

const NOTE_START = /^>\s*\*\*To review/;

export function stripReviewNotes(markdown: string): string {
	const out: string[] = [];
	const lines = markdown.split("\n");
	for (let i = 0; i < lines.length; i++) {
		if (!NOTE_START.test(lines[i])) {
			out.push(lines[i]);
			continue;
		}
		// Skip the whole blockquote, then the blank line that separated it.
		while (i + 1 < lines.length && lines[i + 1].startsWith(">")) i++;
		if (i + 1 < lines.length && lines[i + 1].trim() === "") i++;
	}
	return out.join("\n");
}
