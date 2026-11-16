#!/usr/bin/env node
// Turns the artifacts of ONE walkthrough run into the deliverables, or says exactly what is missing.
//   node scripts/walkthrough-report.mjs                       green run: write out/walkthrough/*, fail if any row is unticked
//   node scripts/walkthrough-report.mjs --progress <dir>      failed run: print coverage + findings from that evidence dir
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const progressDir = args[0] === "--progress" ? args[1] : null;
// --partial <evidence dir>: a clearly labelled PREVIEW of a run that is not green, so the video can be reviewed
// early. It never writes the real deliverables and never claims full coverage.
const partialDir = args[0] === "--partial" ? args[1] : null;
const out = partialDir
	? path.join(root, "out/walkthrough/_preview")
	: path.join(root, "out/walkthrough");
fs.mkdirSync(out, { recursive: true });
const src = partialDir ?? progressDir ?? path.join(root, "out/walkthrough");
const run = path.join(src, "_run");
const json = (f, d) =>
	fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d;

const items = json(path.join(root, "tests/walkthrough/coverage.json"), {
	items: [],
}).items;
const ticked = new Set(json(path.join(run, "ticked.json"), []));
const findings = json(path.join(run, "findings.json"), []);
const steps = json(path.join(run, "steps.json"), []);
const ledger = json(
	path.join(root, "tests/walkthrough/findings-ledger.json"),
	[]
);
const required = items.filter(i => !i.reason);
const missing = required.filter(i => !ticked.has(i.id));
const notDemonstrable = items.filter(i => i.reason);

const esc = s =>
	String(s).replace(
		/[&<>"]/g,
		c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]
	);
const git = a =>
	spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout.trim();

// ---- progress mode: what a failed run achieved ------------------------------------------------------------------
const byKind = k => required.filter(i => i.kind === k);
const summary = () => {
	const lines = [
		`steps recorded: ${steps.length}`,
		`coverage: ${required.length - missing.length}/${required.length} required rows ticked`,
		...["nav", "page", "api"].map(
			k =>
				`  ${k}: ${byKind(k).filter(i => ticked.has(i.id)).length}/${byKind(k).length}`
		),
		`findings: ${findings.length} (${["High", "Medium", "Low"].map(s => `${s} ${findings.filter(f => f.severity === s).length}`).join(", ")})`,
	];
	return lines.join("\n");
};
if (progressDir) {
	const md = [
		"# Progress of a non-green run",
		"",
		"```",
		summary(),
		"```",
		"",
		"## Findings",
		...findings.map(
			f =>
				`- **${f.id}** [${f.severity}] ${f.kind} @ ${f.role} ${f.page} (step: ${f.step}): ${f.text}`
		),
		"",
		"## Unticked rows",
		...missing.map(i => `- ${i.id}`),
		"",
	].join("\n");
	fs.writeFileSync(path.join(progressDir, "progress.md"), md);
	console.log("\n" + summary());
	console.log(
		`details: ${path.relative(root, path.join(progressDir, "progress.md"))}`
	);
	process.exit(0);
}

// ---- green mode -------------------------------------------------------------------------------------------------
if (missing.length && !partialDir) {
	console.error(
		`\nCOVERAGE INCOMPLETE: ${missing.length} required row(s) unticked:\n` +
			missing.map(i => `  - ${i.id}`).join("\n")
	);
	process.exit(2);
}

// video
// the recording is the largest .webm (any other is a stray blank page)
const findVideo = d =>
	fs.existsSync(d)
		? fs
				.readdirSync(d, { recursive: true })
				.map(f => path.join(d, f))
				.filter(f => f.endsWith(".webm"))
				.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0]
		: null;
const video = findVideo(path.join(src, "_pw"));
if (!video) {
	console.error("no video was recorded");
	process.exit(3);
}
fs.copyFileSync(video, path.join(out, "walkthrough.webm"));

// chapters: consecutive steps with the same role and the same "Section:" prefix
const chapters = [];
for (const s of steps) {
	const section = s.name.includes(":") ? s.name.split(":")[0] : s.name;
	const last = chapters.at(-1);
	if (last && last.section === section && last.role === s.role)
		last.end = s.endTime;
	else
		chapters.push({
			section,
			role: s.role,
			start: s.startTime,
			end: s.endTime,
		});
}
const meta = [
	";FFMETADATA1",
	"title=Data Arena: full walkthrough",
	...chapters.flatMap(c => [
		"[CHAPTER]",
		"TIMEBASE=1/1000",
		`START=${Math.round(c.start * 1000)}`,
		`END=${Math.round(c.end * 1000)}`,
		`title=${c.role.toUpperCase()}: ${c.section}`,
	]),
].join("\n");
fs.writeFileSync(path.join(out, "_chapters.txt"), meta);
const ffmpeg = [
	process.env.FFMPEG,
	path.join(process.env.HOME ?? "", ".local/bin/ffmpeg"),
	"ffmpeg",
].find(c => c && spawnSync(c, ["-version"]).status === 0);
let mp4 = false;
if (ffmpeg) {
	const r = spawnSync(
		ffmpeg,
		[
			"-y",
			"-i",
			path.join(out, "walkthrough.webm"),
			"-i",
			path.join(out, "_chapters.txt"),
			"-map_metadata",
			"1",
			"-map_chapters",
			"1",
			"-c:v",
			"libx264",
			"-preset",
			"veryfast",
			"-crf",
			"23",
			"-pix_fmt",
			"yuv420p",
			"-movflags",
			"+faststart",
			path.join(out, "walkthrough.mp4"),
		],
		{ encoding: "utf8" }
	);
	mp4 = r.status === 0;
	if (!mp4)
		console.warn(
			"ffmpeg could not write the mp4; the webm is still delivered.\n" +
				(r.stderr ?? "").split("\n").slice(-6).join("\n")
		);
} else console.warn("ffmpeg not found: only the webm is delivered");

// timeline + screenshots + findings + matrix
fs.copyFileSync(
	path.join(run, "timeline.json"),
	path.join(out, "timeline.json")
);
fs.rmSync(path.join(out, "screenshots"), { recursive: true, force: true });
fs.cpSync(path.join(run, "screenshots"), path.join(out, "screenshots"), {
	recursive: true,
});

const matrixRows = list =>
	list
		.map(i => `| ${i.feature} | \`${i.route}\` | ${i.role} | [x] |`)
		.join("\n");
fs.writeFileSync(
	path.join(out, "coverage-matrix.md"),
	[
		"# Walkthrough coverage matrix (ticked by the recorded run)",
		"",
		`${required.length - missing.length}/${required.length} required rows ticked.${partialDir ? " PARTIAL PREVIEW: not the final deliverable." : ""}`,
		"",
		"| Feature | Route | Role | Status |",
		"| --- | --- | --- | --- |",
		matrixRows(required),
		"",
		"## Not demonstrable here",
		"",
		...notDemonstrable.map(i => `- ${i.feature} \`${i.route}\`: ${i.reason}`),
		"",
	].join("\n")
);

// findings: the ledger (everything found across runs, with its outcome) plus anything this run still reports
const runOpen = findings.filter(
	f =>
		!ledger.some(
			l => l.match && new RegExp(l.match).test(`${f.kind} ${f.text}`)
		)
);
const rows = [
	...ledger.map(l => ({
		id: l.id,
		what: l.title,
		where: l.where ?? "",
		status: l.status,
		how: l.resolution,
	})),
	...runOpen.map(f => ({
		id: f.id,
		what: `[${f.kind}] ${f.text}`,
		where: `${f.role} ${f.page}`,
		status: "Not Fixed",
		how: "Reported by the final run; not yet triaged",
	})),
];
fs.writeFileSync(
	path.join(out, "findings.md"),
	[
		"# Findings",
		"",
		"| ID | Finding | Where | Status | Resolution / reason |",
		"| --- | --- | --- | --- | --- |",
		...rows.map(
			r =>
				`| ${r.id} | ${r.what.replace(/\|/g, "\\|")} | ${r.where} | ${r.status} | ${String(r.how ?? "").replace(/\|/g, "\\|")} |`
		),
		"",
	].join("\n")
);

// pdf
const commit = git(["rev-parse", "--short", "HEAD"]);
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
const fmt = t =>
	`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const badge = s => `<span class="b ${s.replace(/\s/g, "")}">${esc(s)}</span>`;
const html = `<!doctype html><meta charset="utf-8"><title>Data Arena walkthrough</title>
<style>
body{font:11pt/1.4 system-ui,Segoe UI,Roboto,sans-serif;color:#111}h1{font-size:28pt;margin:0 0 6pt}h2{border-bottom:2px solid #ff3d00;padding-bottom:3pt;page-break-before:always}
.cover{height:240mm;display:flex;flex-direction:column;justify-content:center}.cover p{margin:2pt 0;font-size:13pt;color:#374151}
table{border-collapse:collapse;width:100%;font-size:9pt}td,th{border:1px solid #d1d5db;padding:3pt 5pt;vertical-align:top;text-align:left}th{background:#f3f4f6}
.step{page-break-inside:avoid;margin:0 0 10mm}.step img{width:100%;border:1px solid #9ca3af}.cap{font-weight:600;margin:3pt 0}.meta{color:#4b5563;font-size:9pt}
.b{padding:1pt 6pt;border-radius:8pt;font-size:8pt;font-weight:700;color:#fff;background:#6b7280}.b.Fixed{background:#047857}.b.NotFixed{background:#b91c1c}.b.NeedsDecision{background:#b45309}
a{color:#1d4ed8;text-decoration:none}
</style>
<div class="cover"><h1>Data Arena: full walkthrough${partialDir ? " (PARTIAL PREVIEW)" : ""}</h1>
<p>Project: arena-nextjs (Next.js 16, frontend + API in one app)</p><p>Date: ${new Date().toISOString().slice(0, 10)}</p><p>Commit: ${esc(commit)} (${esc(branch)})</p>
<p>${steps.length} steps · ${fmt(steps.at(-1)?.endTime ?? 0)} of video · coverage ${required.length - missing.length}/${required.length} rows ticked · ${rows.length} finding(s) recorded</p>
<p>Recorded from an empty database, on a production build, in one uninterrupted run (one browser context).</p></div>
<h2>Contents</h2><ol><li><a href="#timeline">Timeline</a></li><li><a href="#steps">Steps (screenshot and caption)</a></li><li><a href="#coverage">Coverage matrix</a></li><li><a href="#nd">Not demonstrable here</a></li><li><a href="#findings">Findings</a></li></ol>
<h2 id="timeline">Timeline</h2><table><tr><th>#</th><th>Step</th><th>Role</th><th>Page</th><th>Start</th><th>End</th></tr>
${steps.map(s => `<tr><td>${s.n}</td><td><a href="#s${s.n}">${esc(s.name)}</a></td><td>${s.role}</td><td>${esc(s.page)}</td><td>${fmt(s.startTime)}</td><td>${fmt(s.endTime)}</td></tr>`).join("")}</table>
<h2 id="steps">Steps</h2>
${steps.map(s => `<div class="step" id="s${s.n}"><div class="cap">${s.n}. ${esc(s.name)}</div><div class="meta">${s.role} · ${esc(s.page)} · ${fmt(s.startTime)}–${fmt(s.endTime)}: ${esc(s.caption)}</div><img src="file://${path.join(out, s.screenshotPath)}"></div>`).join("")}
<h2 id="coverage">Coverage matrix: ${required.length - missing.length}/${required.length}</h2><table><tr><th>Feature</th><th>Route</th><th>Role</th><th>Status</th></tr>
${required.map(i => `<tr><td>${esc(i.feature)}</td><td>${esc(i.route)}</td><td>${i.role}</td><td>${ticked.has(i.id) ? "[x]" : "[ ]"}</td></tr>`).join("")}</table>
<h2 id="nd">Not demonstrable here</h2><table><tr><th>Feature</th><th>Route</th><th>Reason</th></tr>
${notDemonstrable.map(i => `<tr><td>${esc(i.feature)}</td><td>${esc(i.route)}</td><td>${esc(i.reason)}</td></tr>`).join("")}</table>
<h2 id="findings">Findings</h2><table><tr><th>ID</th><th>Finding</th><th>Where</th><th>Status</th><th>Resolution / reason</th></tr>
${rows.map(r => `<tr><td>${esc(r.id)}</td><td>${esc(r.what)}</td><td>${esc(r.where)}</td><td>${badge(r.status)}</td><td>${esc(r.how ?? "")}</td></tr>`).join("")}</table>`;
fs.writeFileSync(path.join(out, "_report.html"), html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + path.join(out, "_report.html"));
await page.pdf({
	path: path.join(out, "walkthrough.pdf"),
	format: "A4",
	printBackground: true,
	margin: { top: "14mm", bottom: "16mm", left: "12mm", right: "12mm" },
	displayHeaderFooter: true,
	headerTemplate: "<span></span>",
	footerTemplate: `<div style="font:8px sans-serif;width:100%;text-align:center;color:#6b7280">Data Arena walkthrough · ${commit} · page <span class="pageNumber"></span>/<span class="totalPages"></span></div>`,
});
await browser.close();

console.log(
	`\nDeliverables in ${path.relative(root, out)}/: walkthrough.webm${mp4 ? ", walkthrough.mp4 (" + chapters.length + " chapters)" : ""}, walkthrough.pdf, findings.md, coverage-matrix.md, timeline.json, screenshots/`
);
