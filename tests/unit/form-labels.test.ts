import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// A click on a label must reach its box, and a screen reader must be able to say what the box is for (ISS-0090).
// Read from the parsed code, so what is commented out does not count.

const root = path.join(process.cwd(), "src/client");

const pages = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return pages(full);
		return full.endsWith(".tsx") ? [full] : [];
	});

const opening = (node: ts.Node) =>
	ts.isJsxElement(node)
		? node.openingElement
		: ts.isJsxSelfClosingElement(node)
			? node
			: undefined;
const tag = (node: ts.Node) => opening(node)?.tagName.getText() ?? "";

/** An attribute as text: `"email"` for a plain one, the expression for a computed one. */
const attribute = (node: ts.Node, name: string): string | undefined => {
	const found = opening(node)?.attributes.properties.find(
		p => ts.isJsxAttribute(p) && p.name.getText() === name
	) as ts.JsxAttribute | undefined;
	const value = found?.initializer;
	return value && ts.isJsxExpression(value)
		? value.expression?.getText()
		: value?.getText();
};

/** The boxes in a piece of a page, in order. */
const boxes = (node: ts.Node): ts.Node[] => {
	const found: ts.Node[] = [];
	const look = (n: ts.Node) => {
		if (/^(input|select|textarea)$/.test(tag(n))) found.push(n);
		ts.forEachChild(n, look);
	};
	look(node);
	return found;
};

/** What is wrong with the labels in a piece of code: one line for each. */
const faults = (file: string, code: string): string[] => {
	const source = ts.createSourceFile(
		file,
		code,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX
	);
	const ids = boxes(source).map(box => attribute(box, "id"));
	const wrong: string[] = [];
	const look = (node: ts.Node) => {
		if (tag(node) === "label" && ts.isJsxElement(node) && !boxes(node).length) {
			const target = attribute(node, "htmlFor");
			// the box that follows, up to the next label
			const siblings = ts.isJsxElement(node.parent)
				? [...node.parent.children]
				: [];
			const after = siblings.slice(siblings.indexOf(node) + 1);
			const end = after.findIndex(s => tag(s) === "label");
			const next = after
				.slice(0, end < 0 ? undefined : end)
				.flatMap(s => boxes(s))[0];
			const right = next
				? attribute(next, "id") === target
				: ids.includes(target);
			if (!target || !right) {
				const { line } = source.getLineAndCharacterOfPosition(node.getStart());
				wrong.push(`${file}:${line + 1} htmlFor=${target}`);
			}
		}
		ts.forEachChild(node, look);
	};
	look(source);
	return wrong;
};

describe("labels in forms (ISS-0090)", () => {
	it("sees a label that names no box, or another box", () => {
		const form = (label: string) =>
			`<form><div>${label}<input id="amount" /></div><input id="phone" /></form>`;
		expect(faults("a", form('<label htmlFor="amount">A</label>'))).toEqual([]);
		expect(faults("a", form('<label htmlFor="value">A</label>'))).toHaveLength(
			1
		);
		expect(faults("a", form('<label htmlFor="phone">A</label>'))).toHaveLength(
			1
		);
		expect(faults("a", form("<label>A</label>"))).toHaveLength(1);
	});

	it("each name the box that belongs to them", () => {
		expect(
			pages(root).flatMap(file =>
				faults(path.relative(root, file), fs.readFileSync(file, "utf8"))
			)
		).toEqual([]);
	});
});
