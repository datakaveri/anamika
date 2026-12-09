import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import alias from "@rollup/plugin-alias";
import path from "path";
import fs from "fs";
import tsconfigPaths from "vite-tsconfig-paths";
import type { Plugin } from "vite";
import { stripReviewNotes } from "./tools/docsReviewNotes";

/**
 * Removes "To review" notes from the user guide in production builds, so they
 * never reach the bundle. VITE_DOCS_REVIEW_NOTES=1 keeps them, for a build
 * that reviewers look at.
 */
function docsReviewNotes(): Plugin {
	let keep = true;
	return {
		name: "docs-review-notes",
		configResolved(config) {
			keep = config.command === "serve" || process.env.VITE_DOCS_REVIEW_NOTES === "1";
		},
		transform(code, id) {
			if (keep || !/\/src\/pages\/Docs\/content\/[^/]+\.md\?raw$/.test(id)) return null;
			const m = /^export default (".*");?\s*$/s.exec(code);
			if (!m) this.error(`docs-review-notes: unexpected ?raw module shape for ${id}`);
			return { code: `export default ${JSON.stringify(stripReviewNotes(JSON.parse(m[1])))};`, map: null };
		},
	};
}

/**
 * Writes dist/404.html as a copy of index.html. The Azure static website
 * serves 404.html for any path that is not a file, so client-side routes
 * (/docs/faq, /overview, …) load the app when opened directly instead of
 * Azure's error page. They still answer with HTTP 404; a Front Door rewrite to
 * /index.html would make that a 200.
 */
function spaFallback404(): Plugin {
	let outDir = "dist";
	return {
		name: "spa-fallback-404",
		apply: "build",
		configResolved(config) {
			outDir = path.resolve(config.root, config.build.outDir);
		},
		closeBundle() {
			const index = path.join(outDir, "index.html");
			if (fs.existsSync(index)) fs.copyFileSync(index, path.join(outDir, "404.html"));
		},
	};
}

// https://vitejs.dev/config/
export default defineConfig({
	css: {
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler' // or "modern"
			},
		},
	},
	plugins: [
		react(),
		docsReviewNotes(),
		spaFallback404(),

		// ! Vite's build system relies on TypeScript for type-checking,
		// ! but we can skip the type-checking phase by using the vite-tsconfig-paths plugin.
		tsconfigPaths(),
		alias({
			entries: [
				{ find: "@", replacement: path.resolve(__dirname, "src") },
			],
		}),
	],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "src"),
		},
	},
	optimizeDeps: {
		// Keep MUI + emotion + prop-types on Vite prebundle path to preserve CJS default interop.
		include: [
			"@mui/material",
			"@mui/system",
			"@mui/icons-material",
			"@emotion/react",
			"@emotion/styled",
			"prop-types",
			"styled-components",
		],
	},

	// ! Disable type-checking in esbuild
	esbuild: {
		loader: "tsx",
		jsxFactory: "React.createElement",
		jsxFragment: "React.Fragment",
		legalComments: "none",
	},
	server: {
		proxy: {
			"/suggest-config": {
				target: "http://20.207.206.172:4000",
				changeOrigin: true,
				// Plain http to a bare IP — there is no TLS to verify.
				secure: false,
			},
			// Document OCR (developer mode, /dev/ocr) → ocr-redact-ui on the
			// OCRPipeline VM. Same-origin proxy because the service is plain http
			// with no CORS headers. Dev server only: a deployed build needs
			// VITE_OCR_URL pointing at an https endpoint (see OCR_URL).
			"/ocr-api": {
				target: process.env.OCR_PROXY_TARGET || "http://52.140.216.64:8090",
				changeOrigin: true,
				secure: false,
				rewrite: (p) => p.replace(/^\/ocr-api/, ""),
				// A multi-page scan can take minutes; the service answers only when done.
				timeout: 30 * 60 * 1000,
				proxyTimeout: 30 * 60 * 1000,
			},
		},
	},
	build: {
		rollupOptions: {
			output: {
				// Ensure worker files are properly chunked
				manualChunks: undefined,
			},
		},
	},
	worker: {
		// Ensure workers are properly formatted and have correct MIME types
		format: 'es',
		plugins: () => [
			react(),
			tsconfigPaths(),
		],
	},
});
