import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

export default defineConfig([
	...nextVitals,
	...nextTs,
	prettier,
	globalIgnores([
		".next/**",
		"out/**",
		"node_modules/**",
		"next-env.d.ts",
		"docs/**",
		"public/**",
		"src/server/generated/**",
	]),
	{
		// The ported legacy code is JavaScript-in-TypeScript; these rules would
		// flag it wholesale. They are warnings (tracked in docs/open-items.md),
		// never errors, so `pnpm lint` stays a usable gate for NEW code.
		rules: {
			"@typescript-eslint/no-explicit-any": "off",
			"@typescript-eslint/ban-ts-comment": "off",
			"@typescript-eslint/no-unused-vars": "warn",
			"@typescript-eslint/no-require-imports": "warn",
			"@typescript-eslint/no-unused-expressions": "warn",
			"@typescript-eslint/no-this-alias": "warn",
			"@typescript-eslint/no-empty-object-type": "warn",
			"react-hooks/exhaustive-deps": "warn",
			"react-hooks/rules-of-hooks": "warn",
			"react-hooks/set-state-in-effect": "off",
			"react-hooks/immutability": "off",
			"react-hooks/refs": "off",
			"react-hooks/purity": "off",
			"react-hooks/static-components": "off",
			"react-hooks/preserve-manual-memoization": "off",
			"react-hooks/use-memo": "off",
			"react/no-unescaped-entities": "off",
			"react/display-name": "off",
			"@next/next/no-img-element": "off",
			"@next/next/no-html-link-for-pages": "off",
			"@next/next/no-page-custom-font": "off",
			"import/no-anonymous-default-export": "off",
			"prefer-const": "off",
			"no-var": "off",
			"no-empty": "warn",
			"no-prototype-builtins": "warn",
			"no-useless-escape": "warn",
			"no-case-declarations": "warn",
			"no-redeclare": "warn",
			"jsx-a11y/alt-text": "warn",
		},
	},
	{
		// src/shared runs on both sides: it must not reach into either one.
		files: ["src/shared/**/*.{ts,tsx}"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["@/client/*", "@/server/*", "**/client/*", "**/server/*"],
							message: "src/shared must stay free of client/server imports.",
						},
					],
				},
			],
		},
	},
]);
