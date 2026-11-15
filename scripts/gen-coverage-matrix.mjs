// Generates tests/walkthrough/coverage-matrix.md and coverage.json: the full list of what the walkthrough
// must visit, derived from the code (nav arrays, page registry, API route docs), never written by hand.
//   node scripts/gen-coverage-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const walk = d =>
	fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
		const p = path.join(d, e.name);
		return e.isDirectory() ? walk(p) : [p];
	});

// ---- 1. navigation items, from the arrays in the store -------------------------------------------------------
const NAV_ROLE = { sidebarList: "agent", sidebarListUser: "user" };
const ctx = ts.createSourceFile(
	"Context.tsx",
	read("src/client/store/Context.tsx"),
	ts.ScriptTarget.Latest,
	true,
	ts.ScriptKind.TSX
);
const nav = [];
(function visit(n) {
	if (
		ts.isVariableDeclaration(n) &&
		n.initializer &&
		ts.isArrayLiteralExpression(n.initializer)
	) {
		const items = n.initializer.elements
			.filter(ts.isObjectLiteralExpression)
			.map(o => {
				const get = k =>
					o.properties.find(p => p.name?.getText() === k)?.initializer?.text;
				return { name: get("name"), url: get("url") };
			})
			.filter(i => i.name && i.url);
		if (items.length)
			for (const i of items)
				nav.push({
					list: n.name.getText(),
					role: NAV_ROLE[n.name.getText()] ?? "guest",
					...i,
				});
	}
	ts.forEachChild(n, visit);
})(ctx);

// ---- 2. pages, from the generated registry -------------------------------------------------------------------
const ROLE_OF = { guest: "guest", portal: "user", agent: "agent" };
// "/" is the server-rendered landing page (src/app/page.tsx), not a registry page.
const landing = [{ key: "landing (server-rendered)", role: "guest", url: "/" }];
const pages = [
	...landing,
	...[
		...read("src/client/shell/pageRegistry.ts").matchAll(/^\t"([^"]+)":/gm),
	].map(m => {
		const [folder, ...rest] = m[1].split("/");
		const url = "/" + rest.join("/").replace(/\/?index$/, "");
		return {
			key: m[1],
			role: ROLE_OF[folder],
			url: url === "/" ? "/" : url.replace(/\/$/, ""),
		};
	}),
];

// ---- 3. API routes, from the generated function docs, and whether the client can call them -------------------
// Hint only: every URL string in the client becomes a pattern ("${...}" = wildcard) and a route "has UI" if
// one matches. The authoritative tick is the call the browser is seen making during the run.
const clientPatterns = [];
for (const f of walk(path.join(root, "src/client")).filter(f =>
	/\.(tsx?|jsx?)$/.test(f)
)) {
	const sf = ts.createSourceFile(
		f,
		fs.readFileSync(f, "utf8"),
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX
	);
	const add = text => {
		if (!text.startsWith("/api/v1")) return;
		const re = new RegExp(
			"^" +
				text
					.split("?")[0]
					.split("\u0000")
					.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
					.join("[^/?]+") +
				"$"
		);
		clientPatterns.push({ re, file: path.relative(root, f) });
	};
	(function visit(n) {
		if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
			add(n.text);
		else if (ts.isTemplateExpression(n))
			add(
				n.head.text +
					n.templateSpans.map(sp => "\u0000" + sp.literal.text).join("")
			);
		ts.forEachChild(n, visit);
	})(sf);
}
const routes = [];
for (const f of fs
	.readdirSync(path.join(root, "docs/functions"))
	.filter(f => f.endsWith(".md") && f !== "index.md")) {
	for (const m of read(`docs/functions/${f}`).matchAll(
		/^\| `(GET|POST|PUT|PATCH|DELETE)`\s*\| `([^`]+)`\s*\| ([^|]*)\|/gm
	)) {
		const [, method, p, guards] = m;
		const probe = p.replace(/:[A-Za-z_]+/g, "x");
		const hit = clientPatterns.find(c => c.re.test(probe));
		routes.push({
			method,
			path: p,
			guards: guards.trim(),
			ui: hit?.file ?? null,
		});
	}
}

// ---- 4. what can never be shown to a person at a keyboard ----------------------------------------------------
// Built-ins are known up front; the rest comes from tests/walkthrough/not-demonstrable.json, which records, per
// row id, the reason and the decision taken after a run produced evidence (never guessed here).
const NOT_DEMONSTRABLE = [
	[
		/manage-webhook|manage-transaction-webhook/,
		"server-to-server webhook called by a payment/VTU provider",
	],
	[
		/register-agent/,
		"developer-only endpoint (DEV_USERNAME/DEV_PASSWORD); replaced in the UI by /setup",
	],
	[
		/manage-(paystack|monnify|flutterwave)$|generate-virtual-account/,
		"needs a live Paystack/Flutterwave/Monnify/Cebiz sandbox account (payment widget + verification)",
	],
];
const evidencePath = path.join(root, "tests/walkthrough/not-demonstrable.json");
const evidence = fs.existsSync(evidencePath)
	? JSON.parse(fs.readFileSync(evidencePath, "utf8"))
	: {};
for (const r of routes) {
	const id = `api:${r.method} ${r.path}`;
	const hit = NOT_DEMONSTRABLE.find(([re]) => re.test(r.path));
	if (hit) r.reason = hit[1];
	else if (evidence[id])
		r.reason = `${evidence[id].reason} (decision: ${evidence[id].decision})`;
}

// Evidence rows can exclude ANY item (a page or menu entry nothing links to in this deployment, for example).
const evidenceReason = id =>
	evidence[id]
		? `${evidence[id].reason} (decision: ${evidence[id].decision})`
		: undefined;

// ---- 5. write -------------------------------------------------------------------------------------------------
const items = [
	...nav.map(n => ({
		id: `nav:${n.role}:${n.name}`,
		kind: "nav",
		role: n.role,
		feature: `Nav: ${n.name}`,
		route: n.url,
		reason: evidenceReason(`nav:${n.role}:${n.name}`),
	})),
	...pages.map(p => ({
		id: `page:${p.role}:${p.url}`,
		kind: "page",
		role: p.role,
		feature: `Page: ${p.key}`,
		route: p.url,
		reason: evidenceReason(`page:${p.role}:${p.url}`),
	})),
	...routes.map(r => ({
		id: `api:${r.method} ${r.path}`,
		kind: "api",
		role: /UserAgentAuth/.test(r.guards)
			? "agent"
			: /UserAuth|UserActive/.test(r.guards)
				? "user"
				: "guest",
		feature: `API: ${r.method} ${r.path}`,
		route: r.path,
		ui: r.ui,
		reason: r.reason,
		hint: r.ui ? `client: ${r.ui}` : "no matching URL in the client source",
	})),
];
const demonstrable = items.filter(i => !i.reason);
fs.writeFileSync(
	path.join(root, "tests/walkthrough/coverage.json"),
	JSON.stringify({ items }, null, "\t") + "\n"
);

const table = rows =>
	[
		"| Feature | Route | Role | Status |",
		"| --- | --- | --- | --- |",
		...rows.map(i => `| ${i.feature} | \`${i.route}\` | ${i.role} | [ ] |`),
	].join("\n");
const md = `<!-- AUTO-GENERATED by scripts/gen-coverage-matrix.mjs. Edit the script or the code, not this file. Run: pnpm walkthrough:matrix -->

# Walkthrough coverage matrix

Every row must be ticked by ONE uninterrupted run. The run writes the ticked copy to \`out/walkthrough/coverage-matrix.md\`
and fails if any row is unticked. Rows under "Not demonstrable here" are excluded, each with its reason.

| Kind | Rows |
| --- | --- |
| Navigation items | ${items.filter(i => i.kind === "nav").length} |
| Pages | ${items.filter(i => i.kind === "page").length} |
| API routes with UI | ${items.filter(i => i.kind === "api" && !i.reason).length} |
| Not demonstrable here | ${items.filter(i => i.reason).length} |

## Navigation items (clicked in the sidebar / header)

${table(items.filter(i => i.kind === "nav"))}

## Pages (each reached by clicking, as the role that sees it)

${table(items.filter(i => i.kind === "page"))}

## API routes the UI calls (ticked when the app is seen making the call)

${table(items.filter(i => i.kind === "api" && !i.reason))}

## Not demonstrable here

| Feature | Route | Reason |
| --- | --- | --- |
${items
	.filter(i => i.reason)
	.map(i => `| ${i.feature} | \`${i.route}\` | ${i.reason} |`)
	.join("\n")}
`;
fs.writeFileSync(path.join(root, "tests/walkthrough/coverage-matrix.md"), md);
console.log(
	`coverage: ${nav.length} nav, ${pages.length} pages, ${routes.length} API routes (${routes.filter(r => !r.ui).length} without UI)`
);
