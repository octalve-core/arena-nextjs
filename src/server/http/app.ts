import {
	apiLimiter,
	apiLimiterDouble,
	apiLimiterFive,
} from "../middleware/rate-limiter";
import { assertServerConfig } from "../lib/config";
import { log, logError } from "../lib/logger";
import { requestIdOf } from "../lib/request-id";
import {
	buildRequest,
	cleanupUploads,
	InvalidRequestError,
	PayloadTooLargeError,
} from "./request";
import { ApiResponse } from "./response";
import { runChain, type Router } from "./router";
import type { Middleware } from "./types";

import UserRoute from "../modules/user/user.routes";
import ProviderRoute from "../modules/direct/direct.routes";
import DataRoute from "../modules/data/data.routes";
import CablesRoute from "../modules/cables/cables.routes";
import ElectricityRoute from "../modules/electricity/electricity.routes";
import AirtimeRoute from "../modules/airtime/airtime.routes";
import FileRoute from "../modules/file/file.routes";
import TransactionsRoute from "../modules/transactions/transactions.routes";
import WalletRoute from "../modules/wallet/wallet.routes";
import ContactRoute from "../modules/feedback/feedback.routes";
import SettingsRoute from "../modules/settings/settings.routes";
import UseCaseRoute from "../modules/usecase/usecase.routes";
import NotifyRoute from "../modules/notification/notification.routes";
import EducationRoute from "../modules/education/education.routes";
import UpgradeRoute from "../modules/upgrade/upgrade.routes";
import ApiKeyRoute from "../modules/keys/keys.routes";
import AirtimePinRoute from "../modules/airtime-pin/airtime-pin.routes";
import FaqRoute from "../modules/faqs/faqs.routes";
import DevRoute from "../modules/dev/dev.routes";
import SetupRoute from "../modules/setup/setup.routes";
import StaffRoute from "../modules/staff/staff.routes";

export const API_BASE = "/api/v1";

interface Mount {
	prefix: string;
	limiter: Middleware;
	router: Router;
}

/** Same mount table (and limiter tiers) as the legacy Server.js. */
export const mounts: Mount[] = [
	{ prefix: "/user", limiter: apiLimiterFive, router: UserRoute },
	{ prefix: "/direct", limiter: apiLimiterFive, router: ProviderRoute },
	{ prefix: "/file", limiter: apiLimiter, router: FileRoute },
	{ prefix: "/data", limiter: apiLimiterFive, router: DataRoute },
	{ prefix: "/airtime", limiter: apiLimiterFive, router: AirtimeRoute },
	{ prefix: "/airtime_pin", limiter: apiLimiterFive, router: AirtimePinRoute },
	{ prefix: "/cables", limiter: apiLimiterDouble, router: CablesRoute },
	{
		prefix: "/electricity",
		limiter: apiLimiterDouble,
		router: ElectricityRoute,
	},
	{ prefix: "/faqs", limiter: apiLimiter, router: FaqRoute },
	{
		prefix: "/transactions",
		limiter: apiLimiterDouble,
		router: TransactionsRoute,
	},
	{ prefix: "/wallet", limiter: apiLimiterDouble, router: WalletRoute },
	{ prefix: "/feedback", limiter: apiLimiter, router: ContactRoute },
	{ prefix: "/settings", limiter: apiLimiter, router: SettingsRoute },
	{ prefix: "/usecase", limiter: apiLimiter, router: UseCaseRoute },
	{ prefix: "/notification", limiter: apiLimiter, router: NotifyRoute },
	{ prefix: "/education", limiter: apiLimiter, router: EducationRoute },
	{ prefix: "/upgrade", limiter: apiLimiter, router: UpgradeRoute },
	{ prefix: "/keys", limiter: apiLimiter, router: ApiKeyRoute },
	// Administrators and employees (new in the port, ADR 0017).
	{ prefix: "/staff", limiter: apiLimiter, router: StaffRoute },
	// First-run setup (new in the port, ADR 0012).
	{ prefix: "/setup", limiter: apiLimiterFive, router: SetupRoute },
	// Dev tools (new in the port, ADR 0011): answers 404 unless the dev-tools gate is on.
	{ prefix: "/dev", limiter: apiLimiter, router: DevRoute },
];

const jsonError = (status: number, msg: string, param = "server") =>
	Response.json({ error: [{ msg, param }] }, { status });

/** What `cors()` + `helmet()` did in the legacy server. */
const decorate = (response: Response, request: Request): Response => {
	const headers = response.headers;
	headers.set("Access-Control-Allow-Origin", "*");
	headers.set(
		"Access-Control-Expose-Headers",
		"X-Request-Id, Idempotency-Replayed"
	);
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("X-DNS-Prefetch-Control", "off");
	headers.set("Referrer-Policy", "no-referrer");
	headers.set("Cross-Origin-Resource-Policy", "cross-origin");
	headers.set("Cache-Control", "no-store");
	void request;
	return response;
};

const preflight = (request: Request): Response => {
	const response = new Response(null, { status: 204 });
	response.headers.set(
		"Access-Control-Allow-Methods",
		"GET,HEAD,PUT,PATCH,POST,DELETE"
	);
	response.headers.set(
		"Access-Control-Allow-Headers",
		request.headers.get("access-control-request-headers") || "*"
	);
	return decorate(response, request);
};

export async function handleApi(request: Request): Promise<Response> {
	const startedAt = Date.now();
	const requestId = requestIdOf(request.headers.get("x-request-id"));
	const { pathname } = new URL(request.url);
	let req: Awaited<ReturnType<typeof buildRequest>> | undefined;

	/** Every answer carries the request id and leaves one log line (path only: never the query or the body). */
	const finish = (response: Response): Response => {
		response.headers.set("X-Request-Id", requestId);
		log(response.status >= 500 ? "error" : "info", "api.request", {
			requestId,
			method: request.method,
			path: pathname,
			status: response.status,
			ms: Date.now() - startedAt,
			userId: req?.user?._id ? String(req.user._id) : undefined,
			channel: req?.userAuth,
		});
		return response;
	};

	if (request.method === "OPTIONS") return preflight(request);

	const rest = pathname.slice(API_BASE.length) || "/";
	const mount = mounts.find(
		m => rest === m.prefix || rest.startsWith(`${m.prefix}/`)
	);

	if (!mount)
		return finish(decorate(jsonError(400, "Route not found"), request));

	try {
		const subPath = rest.slice(mount.prefix.length) || "/";
		req = await buildRequest(request, API_BASE + mount.prefix, subPath);
		const res = new ApiResponse();

		// Rate limiting first: rejected requests never touch the database.
		const limited = await runChain([mount.limiter], req, res);
		if (limited === "responded")
			return finish(decorate(res.toResponse(), request));

		assertServerConfig();

		const handled = await mount.router.handle(req, res);
		if (!handled) {
			return finish(decorate(jsonError(400, "Route not found"), request));
		}
		return finish(decorate(res.toResponse(), request));
	} catch (error: any) {
		if (error instanceof InvalidRequestError) {
			return finish(decorate(jsonError(400, error.message, "body"), request));
		}
		if (error instanceof PayloadTooLargeError) {
			return finish(
				decorate(jsonError(413, "Request entity too large", "body"), request)
			);
		}
		logError("api.unhandled", error, {
			requestId,
			method: request.method,
			path: pathname,
		});
		return finish(
			decorate(
				jsonError(500, `Server Error: ${error?.message ?? "unknown"}`),
				request
			)
		);
	} finally {
		await cleanupUploads(req?.files);
	}
}
