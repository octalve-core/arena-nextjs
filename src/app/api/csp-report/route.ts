import { log } from "@/server/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024;

const text = (value: unknown, max = 200) =>
	typeof value === "string" ? value.slice(0, max) : undefined;

/**
 * Where browsers report what the Content-Security-Policy blocked (or would block, in report-only mode). One log
 * line per report, with only the directive and the addresses (never the page's query string, and never the body
 * as sent: it is attacker-controlled text). Always answers 204.
 */
export async function POST(request: Request) {
	try {
		const raw = (await request.text()).slice(0, MAX_BYTES);
		const parsed = JSON.parse(raw);
		const reports = Array.isArray(parsed) ? parsed : [parsed];
		for (const item of reports.slice(0, 5)) {
			const r = item?.["csp-report"] ?? item?.body ?? item;
			const page = text(r?.["document-uri"] ?? r?.documentURL);
			log("warn", "csp.violation", {
				directive: text(
					r?.["effective-directive"] ??
						r?.effectiveDirective ??
						r?.["violated-directive"]
				),
				blocked: text(r?.["blocked-uri"] ?? r?.blockedURL),
				page: page?.split("?")[0],
				disposition: text(r?.disposition),
			});
		}
	} catch {
		// not a report: nothing to record
	}
	return new Response(null, { status: 204 });
}
