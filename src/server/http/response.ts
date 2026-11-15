/**
 * Express-compatible response. Handlers call `status().json()` exactly as they
 * did under Express; the dispatcher turns the recorded result into a Web
 * `Response`. A second send throws, like Express' "headers already sent".
 */
export class ApiResponse {
	statusCode = 200;
	readonly headers = new Headers();
	private payload: string | null = null;
	private listeners: Array<() => void> = [];

	get headersSent(): boolean {
		return this.payload !== null;
	}

	status(code: number): this {
		this.statusCode = code;
		return this;
	}

	set(name: string, value: string | number): this {
		this.headers.set(name, String(value));
		return this;
	}

	setHeader(name: string, value: string | number): this {
		return this.set(name, value);
	}

	header(name: string, value: string | number): this {
		return this.set(name, value);
	}

	json(body?: unknown): this {
		this.assertNotSent();
		if (!this.headers.has("content-type")) {
			this.headers.set("content-type", "application/json; charset=utf-8");
		}
		this.payload = body === undefined ? "" : JSON.stringify(body);
		this.notify();
		return this;
	}

	send(body?: unknown): this {
		if (body !== null && typeof body === "object") return this.json(body);
		this.assertNotSent();
		if (!this.headers.has("content-type")) {
			this.headers.set("content-type", "text/html; charset=utf-8");
		}
		this.payload = body === undefined || body === null ? "" : String(body);
		this.notify();
		return this;
	}

	sendStatus(code: number): this {
		this.statusCode = code;
		return this.send(String(code));
	}

	end(body?: string): this {
		this.assertNotSent();
		this.payload = body ?? "";
		this.notify();
		return this;
	}

	/** Resolves when a response has been recorded. */
	onSent(listener: () => void) {
		if (this.headersSent) listener();
		else this.listeners.push(listener);
	}

	toResponse(): Response {
		const noBody = [101, 204, 205, 304].includes(this.statusCode);
		return new Response(noBody ? null : (this.payload ?? ""), {
			status: this.statusCode,
			headers: this.headers,
		});
	}

	private assertNotSent() {
		if (this.headersSent) {
			const error: any = new Error(
				"Cannot set headers after they are sent to the client"
			);
			error.code = "ERR_HTTP_HEADERS_SENT";
			throw error;
		}
	}

	private notify() {
		const pending = this.listeners;
		this.listeners = [];
		pending.forEach(listener => listener());
	}
}
