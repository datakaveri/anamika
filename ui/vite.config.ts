import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import alias from "@rollup/plugin-alias";
import path from "path";
import tsconfigPaths from "vite-tsconfig-paths";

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
				target: "https://flowgate.iudx.org.in",
				changeOrigin: true,
				secure: true,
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
