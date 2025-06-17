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

	// ! Disable type-checking in esbuild
	esbuild: {
		loader: "tsx",
		jsxFactory: "React.createElement",
		jsxFragment: "React.Fragment",
		legalComments: "none",
		tsconfigRaw: {
			compilerOptions: {
				checkJs: false,
			},
		},
	},
});
