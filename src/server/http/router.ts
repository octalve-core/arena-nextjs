import type { ApiRequest, HandlerInput, Middleware } from "./types";
import type { ApiResponse } from "./response";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL";

interface Layer {
	method: Method;
	path: string;
	regex: RegExp;
	keys: string[];
	handlers: Middleware[];
}

export type ChainResult = "responded" | "fallthrough";

const STALL_TIMEOUT_MS = 15_000;

const flatten = (input: HandlerInput[]): Middleware[] =>
	input.flatMap(item => (Array.isArray(item) ? flatten(item) : [item]));

const compile = (path: string) => {
	const keys: string[] = [];
	const source = path
		.replace(/\/+$/, "")
		.replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
			keys.push(key);
			return "([^/]+?)";
		});
	return { regex: new RegExp(`^${source}/?$`), keys };
};

/** Runs a handler chain with Express `next()` semantics. */
const runChain = (
	handlers: Middleware[],
	req: ApiRequest,
	res: ApiResponse
): Promise<ChainResult> =>
	new Promise((resolve, reject) => {
		let index = 0;
		let settled = false;
		const finish = (fn: () => void) => {
			if (settled) return;
			settled = true;
			fn();
		};
		res.onSent(() => finish(() => resolve("responded")));

		const next = (err?: unknown) => {
			if (settled) return;
			if (err === "route") return finish(() => resolve("fallthrough"));
			if (err) return finish(() => reject(err));
			const handler = handlers[index++];
			if (!handler) return finish(() => resolve("fallthrough"));

			const startedAt = index;
			const afterHandler = () => {
				// Handler returned without responding or calling next(): wait briefly
				// for a late response (e.g. from a callback) before giving up.
				if (settled || res.headersSent || index !== startedAt) return;
				setTimeout(() => {
					if (!settled && !res.headersSent && index === startedAt) {
						finish(() =>
							reject(new Error("Handler finished without sending a response"))
						);
					}
				}, STALL_TIMEOUT_MS).unref?.();
			};

			try {
				const out: any = handler(req, res, next);
				if (out && typeof out.then === "function") {
					out.then(afterHandler, (error: unknown) =>
						finish(() => reject(error))
					);
				} else {
					afterHandler();
				}
			} catch (error) {
				finish(() => reject(error));
			}
		};
		next();
	});

class RouteBuilder {
	constructor(
		private router: Router,
		private path: string
	) {}
	get(...h: HandlerInput[]) {
		this.router.add("GET", this.path, h);
		return this;
	}
	post(...h: HandlerInput[]) {
		this.router.add("POST", this.path, h);
		return this;
	}
	put(...h: HandlerInput[]) {
		this.router.add("PUT", this.path, h);
		return this;
	}
	patch(...h: HandlerInput[]) {
		this.router.add("PATCH", this.path, h);
		return this;
	}
	delete(...h: HandlerInput[]) {
		this.router.add("DELETE", this.path, h);
		return this;
	}
	all(...h: HandlerInput[]) {
		this.router.add("ALL", this.path, h);
		return this;
	}
}

/** Minimal Express-style router: `route()`, verb helpers, `:param` segments. */
export class Router {
	private layers: Layer[] = [];

	add(method: Method, path: string, handlers: HandlerInput[]) {
		const { regex, keys } = compile(path);
		this.layers.push({
			method,
			path,
			regex,
			keys,
			handlers: flatten(handlers),
		});
		return this;
	}

	/**
	 * Every registered route, in order: the verb, the path inside the router and its handler chain. Nothing in the
	 * app reads this; the authorization audit test (tests/integration/route-authorization.test.ts) uses it to
	 * enumerate the whole API, so a route added without a decision about who may call it fails a test.
	 */
	routes(): ReadonlyArray<{
		method: Method;
		path: string;
		handlers: readonly Middleware[];
	}> {
		return this.layers.map(({ method, path, handlers }) => ({
			method,
			path,
			handlers,
		}));
	}

	route(path: string) {
		return new RouteBuilder(this, path);
	}

	get(path: string, ...h: HandlerInput[]) {
		return this.add("GET", path, h);
	}
	post(path: string, ...h: HandlerInput[]) {
		return this.add("POST", path, h);
	}
	put(path: string, ...h: HandlerInput[]) {
		return this.add("PUT", path, h);
	}
	patch(path: string, ...h: HandlerInput[]) {
		return this.add("PATCH", path, h);
	}
	delete(path: string, ...h: HandlerInput[]) {
		return this.add("DELETE", path, h);
	}

	/** Returns true when some route produced the response. */
	async handle(req: ApiRequest, res: ApiResponse): Promise<boolean> {
		for (const layer of this.layers) {
			if (layer.method !== "ALL" && layer.method !== req.method) continue;
			const match = layer.regex.exec(req.path);
			if (!match) continue;

			// as registered, so that a rule about a route can name it (staff-access.ts)
			req.routePath = layer.path;
			req.params = {};
			layer.keys.forEach((key, i) => {
				try {
					req.params[key] = decodeURIComponent(match[i + 1]);
				} catch {
					req.params[key] = match[i + 1];
				}
			});

			const result = await runChain(layer.handlers, req, res);
			if (result === "responded") return true;
		}
		return false;
	}
}

export { runChain };
