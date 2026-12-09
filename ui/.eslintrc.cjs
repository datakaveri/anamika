// NOTE: this file previously defined `extends`, `plugins` and `rules` twice.
// JavaScript keeps the last definition of a duplicate key, so the second
// `extends: ["prettier"]` silently replaced the TypeScript and React configs
// and lint checked almost nothing. The keys are merged below.
//
// Formatting is handled by Prettier directly (see .prettierrc.json), not as an
// ESLint rule, so no eslint-plugin-prettier / eslint-config-prettier is needed.
module.exports = {
	root: true,
	env: { browser: true, es2020: true },
	extends: [
		"eslint:recommended",
		"plugin:@typescript-eslint/recommended",
		"plugin:react-hooks/recommended",
	],
	ignorePatterns: ["dist", ".eslintrc.cjs"],
	parser: "@typescript-eslint/parser",
	plugins: ["react-refresh"],
	rules: {
		"react-refresh/only-export-components": [
			"warn",
			{ allowConstantExport: true },
		],
	},
};
