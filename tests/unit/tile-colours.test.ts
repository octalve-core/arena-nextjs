import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A coloured tile is written in white unless it says otherwise, so each end of its colour must be dark enough for
// white, or light enough for black (ISS-0094). The accessibility check cannot judge text on a gradient.

const root = path.join(process.cwd(), "src/client");

const sources = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return sources(full);
		return /\.tsx?$/.test(full) ? [full] : [];
	});

/** WCAG relative luminance of `#rrggbb` or `rgba()` laid over the page's white. */
const luminance = (colour: string) => {
	const [r, g, b, a = 1] = colour.startsWith("#")
		? [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16))
		: colour.match(/[\d.]+/g)!.map(Number);
	const [lr, lg, lb] = [r, g, b].map(v => {
		const c = (v * a + 255 * (1 - a)) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
};

const tiles = sources(root).flatMap(file => {
	const code = fs.readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "");
	return [
		...code.matchAll(
			/linear-gradient\((?:[^()"`]|\([^()]*\))*\)(["`],\s*(?:textColor|color): "#000")?/g
		),
	].map(match => ({
		where: `${path.relative(root, file)}: ${match[0]}`,
		black: Boolean(match[1]),
		colours: match[0].match(/#[0-9a-f]{6}|rgba\([^)]*\)/gi)!,
	}));
});

describe("coloured tiles", () => {
	it("are all read", () => {
		expect(tiles.length).toBeGreaterThan(30);
	});

	it("can be read, in white or in black", () => {
		const faint = tiles.filter(({ black, colours }) =>
			colours.some(colour => {
				const l = luminance(colour);
				return (black ? (l + 0.05) / 0.05 : 1.05 / (l + 0.05)) < 4.5;
			})
		);
		expect(faint.map(tile => tile.where)).toEqual([]);
	});
});
