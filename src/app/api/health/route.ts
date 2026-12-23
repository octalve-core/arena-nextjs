import { databaseConnected } from "@/server/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe for load balancers and uptime monitors.
 * Always 200 while the process is up; `db` reports whether PostgreSQL answers
 * (one trivial query, remembered for 10 seconds, so probing never keeps the database busy).
 */
export async function GET() {
	return Response.json(
		{ status: "ok", db: await databaseConnected() },
		{ headers: { "Cache-Control": "no-store" } }
	);
}
