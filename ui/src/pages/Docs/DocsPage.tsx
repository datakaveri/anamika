import { useEffect, type ReactNode } from "react";
import { Link as RouterLink, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Element, ElementContent } from "hast";
import {
	Alert,
	Box,
	Button,
	Link,
	List,
	ListItemButton,
	ListItemText,
	MenuItem,
	TextField,
	Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import { DEFAULT_DOC_SLUG, DOC_PAGES, docHref, headingId } from "./docsContent";
import "./DocsPage.scss";

function textOf(node: ElementContent | Element): string {
	if (node.type === "text") return node.value;
	if (node.type === "element") return node.children.map(textOf).join("");
	return "";
}

function heading(level: 2 | 3) {
	const Tag = `h${level}` as const;
	return ({ node, children }: { node?: Element; children?: ReactNode }) => (
		<Tag id={node ? headingId(textOf(node)) : undefined}>{children}</Tag>
	);
}

/** Blockquotes opening with this are review notes; see tools/docsReviewNotes.ts. */
const REVIEW_NOTE_PREFIX = "To review";

const components: Components = {
	// The page title comes from the file's own "# Title".
	h1: ({ children }) => (
		<Typography variant="h4" component="h1" className="docs-title">
			{children}
		</Typography>
	),
	h2: heading(2),
	h3: heading(3),
	a: ({ href = "", children }) => {
		const internal = docHref(href);
		if (internal) {
			return (
				<Link component={RouterLink} to={internal}>
					{children}
				</Link>
			);
		}
		if (href.startsWith("#")) return <Link href={href}>{children}</Link>;
		return (
			<Link href={href} target="_blank" rel="noopener noreferrer">
				{children}
			</Link>
		);
	},
	blockquote: ({ node, children }) => {
		const isReviewNote = node ? textOf(node).trim().startsWith(REVIEW_NOTE_PREFIX) : false;
		// Present only in dev servers: production builds strip them (tools/docsReviewNotes.ts).
		if (isReviewNote) {
			return (
				<Alert severity="warning" variant="outlined" className="docs-callout docs-review-note">
					{children}
				</Alert>
			);
		}
		return (
			<Alert severity="info" icon={false} className="docs-callout">
				{children}
			</Alert>
		);
	},
	// Wide tables scroll inside their own box instead of widening the page.
	table: ({ children }) => (
		<Box className="docs-table-wrap">
			<table>{children}</table>
		</Box>
	),
};

const DocsPage = () => {
	const { slug } = useParams<{ slug: string }>();
	const { hash } = useLocation();
	const navigate = useNavigate();

	const index = DOC_PAGES.findIndex((p) => p.slug === slug);
	const page = DOC_PAGES[index];

	// Land on the anchor when there is one, otherwise at the top of the new page.
	useEffect(() => {
		if (!page) return;
		const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
		if (target) target.scrollIntoView();
		else window.scrollTo(0, 0);
	}, [page, hash]);

	if (!page) return <Navigate to={`/docs/${DEFAULT_DOC_SLUG}`} replace />;

	const prev = DOC_PAGES[index - 1];
	const next = DOC_PAGES[index + 1];

	return (
		<Box className="docs-page">
			<Box className="docs-header">
				<Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate("/")}>
					Back
				</Button>
				<Typography variant="overline" color="text.secondary" className="docs-eyebrow">
					Documentation
				</Typography>
			</Box>

			{/* Phones get a picker; the side list needs width a phone does not have. */}
			<TextField
				select
				fullWidth
				size="small"
				label="Page"
				value={page.slug}
				onChange={(e) => navigate(`/docs/${e.target.value}`)}
				className="docs-mobile-nav"
				sx={{ display: { xs: "flex", md: "none" } }}
			>
				{DOC_PAGES.map((p) => (
					<MenuItem key={p.slug} value={p.slug}>
						{p.label}
					</MenuItem>
				))}
			</TextField>

			<Box className="docs-layout">
				<Box component="nav" aria-label="Documentation pages" sx={{ display: { xs: "none", md: "block" } }}>
					{/* sx, not the stylesheet: MUI's own `position: relative` on List
					    outranks a class rule and would turn `top` into a 96px shift. */}
					<List dense className="docs-side-nav" sx={{ position: "sticky", top: 96 }}>
						{DOC_PAGES.map((p) => (
							<ListItemButton
								key={p.slug}
								component={RouterLink}
								to={`/docs/${p.slug}`}
								selected={p.slug === page.slug}
							>
								<ListItemText primary={p.label} />
							</ListItemButton>
						))}
					</List>
				</Box>

				<Box component="article" className="docs-body">
					<ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
						{page.markdown}
					</ReactMarkdown>

					<Box className="docs-pager">
						{prev ? (
							<Button component={RouterLink} to={`/docs/${prev.slug}`} startIcon={<ArrowBackIcon />}>
								{prev.label}
							</Button>
						) : (
							<span />
						)}
						{next && (
							<Button component={RouterLink} to={`/docs/${next.slug}`} endIcon={<ArrowForwardIcon />}>
								{next.label}
							</Button>
						)}
					</Box>
				</Box>
			</Box>
		</Box>
	);
};

export default DocsPage;
