/**
 * The user guide. Each page is a Markdown file in ./content, shipped as text and
 * rendered by DocsPage. Pages link to each other by file name
 * (`03-techniques.md#k-anonymity`) so the files also read correctly on GitHub;
 * DocsPage rewrites those links to /docs/<slug>.
 */

const files = import.meta.glob("./content/*.md", {
	query: "?raw",
	import: "default",
	eager: true,
}) as Record<string, string>;

export interface DocPage {
	slug: string;
	/** Label in the side navigation. */
	label: string;
	file: string;
	markdown: string;
}

const PAGES: { slug: string; label: string; file: string }[] = [
	{ slug: "getting-started", label: "Getting started", file: "01-getting-started.md" },
	{ slug: "which-option", label: "Which option for my data?", file: "02-which-option.md" },
	{ slug: "techniques", label: "Privacy techniques explained", file: "03-techniques.md" },
	{ slug: "inputs-and-outputs", label: "Your data in, your results out", file: "04-inputs-and-outputs.md" },
	{ slug: "faq", label: "FAQ", file: "05-faq.md" },
];

export const DOC_PAGES: DocPage[] = PAGES.map((p) => {
	const markdown = files[`./content/${p.file}`];
	if (markdown === undefined) throw new Error(`Missing docs page ./content/${p.file}`);
	return { ...p, markdown };
});

export const DEFAULT_DOC_SLUG = DOC_PAGES[0].slug;

const SLUG_BY_FILE = new Map(DOC_PAGES.map((p) => [p.file, p.slug]));

/**
 * `04-inputs-and-outputs.md#size-limits` → `/docs/inputs-and-outputs#size-limits`.
 * Returns null for anything that is not a link to another guide page.
 */
export function docHref(href: string): string | null {
	const m = /^(?:\.\/)?([\w-]+\.md)(#[\w-]+)?$/.exec(href);
	if (!m) return null;
	const slug = SLUG_BY_FILE.get(m[1]);
	return slug ? `/docs/${slug}${m[2] ?? ""}` : null;
}

/** GitHub-style heading anchor: "Is my data safe?" → "is-my-data-safe". */
export function headingId(text: string): string {
	return text
		.toLowerCase()
		.trim()
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.replace(/\s/g, "-");
}
