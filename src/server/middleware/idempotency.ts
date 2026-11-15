import type { ApiRequest, ApiResponse, NextFn } from "../http/types";
import crypto from "crypto";
import IdempotencyKeyModel from "../models/idempotency-key.model";

const buildStableString = value => {
	if (Array.isArray(value)) {
		return `[${value.map(item => buildStableString(item)).join(",")}]`;
	}

	if (value && typeof value === "object") {
		return `{${Object.keys(value)
			.sort()
			.map(key => `${JSON.stringify(key)}:${buildStableString(value[key])}`)
			.join(",")}}`;
	}

	return JSON.stringify(value);
};

const getRequestHash = req => {
	const payload: any = {
		method: req.method,
		path: req.baseUrl + req.path,
		body: req.body || {},
	};

	return crypto
		.createHash("sha256")
		.update(buildStableString(payload))
		.digest("hex");
};

const idempotencyError = (res, statusCode, message) => {
	return res.status(statusCode).json({
		error: [{ msg: message, param: "idempotency_key" }],
	});
};

export const paymentIdempotency = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		const rawKey =
			req.header("Idempotency-Key") || req.header("X-Idempotency-Key");

		if (!rawKey) return next();

		const key = rawKey.trim();
		if (!key || key.length < 8 || key.length > 128) {
			return idempotencyError(
				res,
				400,
				"Invalid Idempotency-Key. Use 8 to 128 characters"
			);
		}

		if (!req?.user?._id) return next();

		const requestHash = getRequestHash(req);
		const scope = `${req.method}:${req.baseUrl + req.path}`;
		const filter: any = { user: req.user._id, key, scope };

		const write = await IdempotencyKeyModel.findOneAndUpdate(
			filter,
			{
				$setOnInsert: {
					user: req.user._id,
					key,
					scope,
					requestHash,
					status: "in_progress",
					lastRunAt: new Date(),
				},
			},
			{ upsert: true, new: true, rawResult: true }
		);

		const existing = write?.value;
		const isNew = !write?.lastErrorObject?.updatedExisting;

		if (!isNew) {
			if (existing?.requestHash !== requestHash) {
				return idempotencyError(
					res,
					409,
					"Idempotency-Key already used with a different request payload"
				);
			}

			if (existing?.status === "in_progress") {
				return idempotencyError(
					res,
					409,
					"A request with this Idempotency-Key is already being processed"
				);
			}

			res.set("Idempotency-Replayed", "true");
			return res
				.status(existing?.responseStatus || 200)
				.json(existing?.responseBody || { msg: "Request already processed" });
		}

		const docId = existing?._id;
		let responseStatus = 200;

		const originalStatus = res.status.bind(res);
		res.status = statusCode => {
			responseStatus = statusCode;
			return originalStatus(statusCode);
		};

		const originalJson = res.json.bind(res);
		res.json = body => {
			IdempotencyKeyModel.findByIdAndUpdate(docId, {
				status: responseStatus >= 500 ? "failed" : "completed",
				responseStatus,
				responseBody: body,
				lastRunAt: new Date(),
			}).catch(error => {
				console.log({ idempotencyStoreError: error?.message });
			});

			return originalJson(body);
		};

		next();
	} catch (error) {
		console.log({ idempotencyError: error?.message });
		next();
	}
};
