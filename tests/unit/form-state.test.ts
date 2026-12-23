import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// ISS-0044: a form that checks the account while it is typed into (useValidation) must write its fields from the
// latest state. `setState({ ...state, ... })` writes a copy taken at the last render back, and the key typed since
// is lost: the meter number lost its last digit and the purchase went to the wrong meter.
const client = path.resolve(__dirname, "../../src/client");

const sources = (dir: string): string[] =>
	fs
		.readdirSync(dir, { withFileTypes: true })
		.flatMap(entry =>
			entry.isDirectory()
				? sources(path.join(dir, entry.name))
				: /\.tsx?$/.test(entry.name)
					? [path.join(dir, entry.name)]
					: []
		);

const forms = sources(client).filter(
	file =>
		/\buseValidation\(/.test(fs.readFileSync(file, "utf8")) &&
		!file.endsWith("useFetch.ts")
);

describe("forms that check an account as it is typed (ISS-0044)", () => {
	it("are found (so this test cannot pass by looking at nothing)", () => {
		const names = forms.map(file => path.relative(client, file)).sort();
		expect(names).toEqual(
			expect.arrayContaining([
				"components/Products/electricity-bills.tsx",
				"components/Products/tv-subscriptions.tsx",
				"components/Products/education.tsx",
			])
		);
	});

	it.each(forms.map(file => [path.relative(client, file), file]))(
		"%s writes its fields from the latest state, never from a copy",
		(_name, file) => {
			const source = fs.readFileSync(file, "utf8");
			expect(source).not.toMatch(/setState\(\s*\{\s*\.\.\.state\b/);
		}
	);
});
