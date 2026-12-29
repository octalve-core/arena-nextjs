import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { pressable, rowPress } from "@/client/lib/pressable";

// Whatever a click opens, the keyboard must open too (ISS-0093). Read from the parsed code, so what is commented out
// does not count.

const root = path.join(process.cwd(), "src/client");

const pages = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return pages(full);
		return full.endsWith(".tsx") ? [full] : [];
	});

const CONTROLS = ["a", "button", "input", "select", "textarea"];
const ICON = /^(Ai|Bi|Bs|Fa|Gi|Hi|Io|Md|Ri)[A-Z]/; // react-icons draw an <svg>

/** Each element that listens for the mouse and that the Tab key does not reach, as "file:line <tag>". */
const mouseOnly = (file: string, code: string): string[] => {
	const source = ts.createSourceFile(
		file,
		code,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX
	);
	const found: string[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			const tag = node.tagName.getText();
			const names = node.attributes.properties
				.filter(ts.isJsxAttribute)
				.map(p => p.name.getText());
			const spreads = node.attributes.properties
				.filter(ts.isJsxSpreadAttribute)
				.map(p => p.getText())
				.join();
			const plain = /^[a-z]/.test(tag) && !CONTROLS.includes(tag);
			const mouse = names.some(n =>
				/^on(Click|DoubleClick|MouseDown)$/.test(n)
			);
			const wrong =
				((plain || ICON.test(tag)) && !tag.includes(".") && mouse) ||
				(tag === "a" && !names.includes("href") && !spreads) ||
				// the row needs a button for the keyboard
				(spreads.includes("rowPress(") &&
					!node.parent.getText().includes("<RowButton"));
			if (wrong) {
				const { line } = source.getLineAndCharacterOfPosition(node.getStart());
				found.push(`${file}:${line + 1} <${tag}>`);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
};

describe("what reacts to the mouse", () => {
	it("reacts to the keyboard as well, on every page", () => {
		const found = pages(root).flatMap(file =>
			mouseOnly(path.relative(root, file), fs.readFileSync(file, "utf8"))
		);
		expect(found, found.join("\n")).toEqual([]);
	});

	it.each([
		["<div onClick={open} />", 1],
		["<BiCopy onClick={copy} />", 1],
		["<a onClick={open}>x</a>", 1],
		["<div {...rowPress(open)}>x</div>", 1],
		["<div {...rowPress(open)}><RowButton onClick={open} /></div>", 0],
		["<div {...pressable(open)} />", 0],
		["<button onClick={open} />", 0],
		["<Buttons onClick={open} />", 0],
	])("is told apart: %s", (code, faults) => {
		expect(mouseOnly("x.tsx", `const x = ${code};`)).toHaveLength(faults);
	});

	it("comes from react-scroll only through the link that has an address", () => {
		const direct = pages(root)
			.filter(file => fs.readFileSync(file, "utf8").includes('"react-scroll"'))
			.map(file => path.relative(root, file));
		expect(direct).toEqual(["components/scroll-link.tsx"]);
	});
});

describe("pressable", () => {
	const key = (name: string) => ({ key: name, preventDefault: vi.fn() });

	it("does the same for a click, Enter and Space, and nothing for other keys", () => {
		const press = vi.fn();
		const { onClick, onKeyDown, role, tabIndex } = pressable(press);
		expect([role, tabIndex]).toEqual(["button", 0]);
		onClick();
		const space = key(" ");
		for (const e of [key("Enter"), space]) onKeyDown(e as never);
		expect(press).toHaveBeenCalledTimes(3);
		expect(space.preventDefault).toHaveBeenCalled(); // the page stays where it is

		const tab = key("Tab");
		onKeyDown(tab as never);
		expect(press).toHaveBeenCalledTimes(3);
		expect(tab.preventDefault).not.toHaveBeenCalled();
	});
});

describe("rowPress", () => {
	it("leaves a click on a control of the row to that control", () => {
		const press = vi.fn();
		const { onClick } = rowPress(press);
		const on = (control: unknown) =>
			onClick({ target: { closest: () => control } } as never);
		on({});
		expect(press).not.toHaveBeenCalled();
		on(null);
		expect(press).toHaveBeenCalledTimes(1);
	});
});
