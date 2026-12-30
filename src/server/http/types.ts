import type { ApiResponse } from "./response";

export type { ApiResponse };

/** A file received through multipart/form-data (mirrors express-fileupload with useTempFiles). */
export interface UploadedFile {
	name: string;
	mimetype: string;
	size: number;
	tempFilePath: string;
	data: Buffer;
	mv: (destination: string) => Promise<void>;
}

/**
 * Express-compatible request. Controllers, middleware and validators written
 * for Express run against this unchanged. Auth middleware attaches extra
 * fields (`user`, `userAuth`, ...), hence the index signature.
 */
export interface ApiRequest {
	method: string;
	/** Mount prefix, e.g. `/api/v1/wallet` */
	baseUrl: string;
	/** Path inside the mounted router, e.g. `/manage-paystack` */
	path: string;
	/** The route that matched, as registered in the router, e.g. `/manage-users/:user` */
	routePath?: string;
	originalUrl: string;
	ip: string;
	body: any;
	/** The request body exactly as received (JSON requests only): webhook signatures are over these bytes. */
	rawBody?: string;
	query: Record<string, any>;
	params: Record<string, string>;
	headers: Record<string, string>;
	cookies: Record<string, string>;
	files?: Record<string, UploadedFile | UploadedFile[]>;
	header: (name: string) => string | undefined;
	get: (name: string) => string | undefined;
	[key: string]: any;
}

export type NextFn = (err?: unknown) => void;

export type Middleware = (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => unknown;

/** A handler, or (nested) arrays of handlers such as express-validator chains. */
export type HandlerInput = Middleware | HandlerInput[];
