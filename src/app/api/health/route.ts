import mongoose from "mongoose";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe for load balancers and uptime monitors.
 * Always 200 while the process is up; `db` reports whether Mongo is connected
 * (it does not open a connection itself, so probing never loads the database).
 */
export async function GET() {
	return Response.json(
		{ status: "ok", db: mongoose.connection.readyState === 1 },
		{ headers: { "Cache-Control": "no-store" } }
	);
}
