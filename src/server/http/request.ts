import fs from "fs/promises";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import qs from "qs";
import type { ApiRequest, UploadedFile } from "./types";

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Max accepted body sizes (bytes). Express' json() default was 100kb. */
export const BODY_LIMITS = {
	text: 1024 * 1024, // json + urlencoded
	multipart: 25 * 1024 * 1024, // uploads (UI allows up to 20MB per file)
};

export class PayloadTooLargeError extends Error {
	constructor(public limit: number) {
		super("Request entity too large");
	}
}

/**
 * A request that cannot be stored: PostgreSQL's text and jsonb refuse the NUL character (U+0000), and a database
 * refusal is a 500. It is answered as the 400 it is, before any handler or query runs.
 */
export class InvalidRequestError extends Error {}

const NUL = "\u0000";
/** Does this parsed body or query hold a NUL, in a value or in a name? (Depth is bounded: a body cannot loop us.) */
export const hasNul = (value: unknown, depth = 0): boolean => {
	if (typeof value === "string") return value.includes(NUL);
	if (value === null || typeof value !== "object" || depth > 64) return false;
	for (const [key, inner] of Object.entries(value))
		if (key.includes(NUL) || hasNul(inner, depth + 1)) return true;
	return false;
};

const assertWithin = (bytes: number, limit: number) => {
	if (bytes > limit) throw new PayloadTooLargeError(limit);
};

const parseCookies = (header?: string): Record<string, string> => {
	const out: Record<string, string> = {};
	if (!header) return out;
	for (const part of header.split(";")) {
		const index = part.indexOf("=");
		if (index < 0) continue;
		const key = part.slice(0, index).trim();
		if (!key) continue;
		try {
			out[key] = decodeURIComponent(part.slice(index + 1).trim());
		} catch {
			out[key] = part.slice(index + 1).trim();
		}
	}
	return out;
};

/**
 * Client IP, used for rate limiting and login device info.
 * Platform headers win (set by the edge, not forgeable by the client). For
 * X-Forwarded-For we take the entry added by the Nth trusted proxy from the
 * RIGHT (TRUSTED_PROXY_HOPS, default 1); the left-most entry is client-supplied
 * and trivially spoofed, which would let anyone dodge the rate limiter.
 */
const clientIp = (headers: Record<string, string>): string => {
	const platform =
		headers["cf-connecting-ip"] || headers["x-vercel-forwarded-for"];
	if (platform) return platform.split(",")[0].trim();

	const chain = headers["x-forwarded-for"]
		?.split(",")
		.map(part => part.trim())
		.filter(Boolean);
	if (chain?.length) {
		const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
		return chain[Math.max(0, chain.length - hops)];
	}
	return headers["x-real-ip"] || "127.0.0.1";
};

/** Removes upload temp files that handlers did not delete themselves. */
export const cleanupUploads = async (files: ApiRequest["files"]) => {
	if (!files) return;
	const all = Object.values(files).flat();
	await Promise.all(
		all.map(file => fs.unlink(file.tempFilePath).catch(() => undefined))
	);
};

const toUploadedFile = async (file: File): Promise<UploadedFile> => {
	const data = Buffer.from(await file.arrayBuffer());
	const tempFilePath = path.join(os.tmpdir(), `arena-upload-${randomUUID()}`);
	await fs.writeFile(tempFilePath, data);
	return {
		name: file.name,
		mimetype: file.type,
		size: file.size,
		tempFilePath,
		data,
		mv: async destination => {
			await fs.copyFile(tempFilePath, destination);
		},
	};
};

const readBody = async (
	request: Request
): Promise<{ body: any; rawBody?: string; files?: ApiRequest["files"] }> => {
	if (!BODY_METHODS.has(request.method)) return { body: {} };
	const type = request.headers.get("content-type") || "";
	const declared = Number(request.headers.get("content-length") || 0);
	assertWithin(
		declared,
		type.includes("multipart/form-data")
			? BODY_LIMITS.multipart
			: BODY_LIMITS.text
	);

	try {
		if (type.includes("application/json")) {
			const text = await request.text();
			assertWithin(text.length, BODY_LIMITS.text);
			return { body: text ? JSON.parse(text) : {}, rawBody: text };
		}
		if (type.includes("application/x-www-form-urlencoded")) {
			const text = await request.text();
			assertWithin(text.length, BODY_LIMITS.text);
			return { body: qs.parse(text) };
		}
		if (type.includes("multipart/form-data")) {
			const form = await request.formData();
			const body: Record<string, any> = {};
			const files: Record<string, UploadedFile | UploadedFile[]> = {};
			for (const [key, value] of form.entries()) {
				if (typeof value === "string") {
					body[key] = value;
					continue;
				}
				const uploaded = await toUploadedFile(value);
				const existing = files[key];
				if (!existing) files[key] = uploaded;
				else if (Array.isArray(existing)) existing.push(uploaded);
				else files[key] = [existing, uploaded];
			}
			return { body, files: Object.keys(files).length ? files : undefined };
		}
	} catch (error) {
		if (error instanceof PayloadTooLargeError) throw error;
		// Malformed body: handlers see an empty body and fail validation, as before.
	}
	return { body: {} };
};

export const buildRequest = async (
	request: Request,
	baseUrl: string,
	subPath: string
): Promise<ApiRequest> => {
	const url = new URL(request.url);
	const headers: Record<string, string> = {};
	request.headers.forEach((value, key) => {
		headers[key.toLowerCase()] = value;
	});

	const { body, rawBody, files } = await readBody(request);
	const query = qs.parse(url.search.replace(/^\?/, ""));
	if (hasNul(body) || hasNul(query))
		throw new InvalidRequestError(
			"The request holds a character that is not allowed"
		);
	const lookup = (name: string) => headers[name.toLowerCase()];

	return {
		method: request.method.toUpperCase(),
		baseUrl,
		path: subPath,
		originalUrl: url.pathname + url.search,
		ip: clientIp(headers),
		body,
		rawBody,
		query,
		params: {},
		headers,
		cookies: parseCookies(headers.cookie),
		files,
		header: lookup,
		get: lookup,
	};
};
