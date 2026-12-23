import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspect } from "node:util";
import { ApiResponse } from "@/server/http/response";
import type { ApiRequest } from "@/server/http/types";
import { PASSWORD_RULE } from "@/shared/password";

// RegisterUser: ISS-0023 (the OTP setting was ignored), ISS-0009 (Monnify rollback lost its token),
// and the admin-notification exclusion that used to be one person's address in the code.
// In-memory fakes: no database, no mail, no Monnify.
const db = vi.hoisted(() => ({
	usecase: {} as any,
	users: [] as any[],
	wallets: [] as any[],
	userFind: vi.fn(),
	userDelete: vi.fn(),
	userUpdate: vi.fn(),
	mail: vi.fn(),
	axiosPost: vi.fn(),
	axiosDelete: vi.fn(),
}));

vi.mock("@/server/repositories/config.repository", () => ({
	configRepository: { useCaseOrCreate: async () => db.usecase },
}));
vi.mock("@/server/repositories/user.repository", () => ({
	userRepository: {
		findByEmail: async () => null,
		findByBvn: async () => null,
		findByTelephone: async () => null,
		findByToken: async () => null,
		findByReferralCode: async () => null,
		create: async (data: any) => {
			db.users.push(data);
			return { _id: "u-new", ...data };
		},
		remove: db.userDelete,
		setWallet: db.userUpdate,
		findAdminsExcept: db.userFind,
	},
}));
vi.mock("@/server/repositories/wallet.repository", () => ({
	walletRepository: {
		findByWalletId: async () => null,
		create: async (user: unknown, wallet_id: string) => {
			db.wallets.push({ user, wallet_id });
			return { _id: "w-new", user, wallet_id };
		},
		remove: vi.fn(),
	},
}));
vi.mock("@/server/lib/mailer", () => ({
	EmailGmail: (...a: unknown[]) => db.mail(...a),
}));
vi.mock("axios", () => ({
	default: { post: db.axiosPost, delete: db.axiosDelete, get: vi.fn() },
}));
vi.mock("bcryptjs", () => ({
	default: {
		genSalt: async () => "salt",
		hash: async () => "hashed",
		compare: async () => true,
	},
}));

const body = {
	firstName: "Ada",
	lastName: "Obi",
	email: "Ada@X.test",
	telephone: "08031234567",
	bvn: "12345678901",
	password: "Passw0rd!x",
	dateOfBirth: "1990-01-01",
};
const register = async (overrides: object = {}) => {
	const { RegisterUser } =
		await import("@/server/modules/user/user.controller");
	const res = new ApiResponse();
	await RegisterUser(
		{ body: { ...body, ...overrides }, headers: {} } as unknown as ApiRequest,
		res
	);
	const out = res.toResponse();
	return { status: out.status, body: await out.json().catch(() => null) };
};

beforeEach(() => {
	vi.clearAllMocks();
	db.users.length = 0;
	db.wallets.length = 0;
	db.userFind.mockResolvedValue([]);
	db.usecase = { registration: "enable", otpRegistration: "disable" };
});
afterEach(() => vi.unstubAllEnvs());

describe("ISS-0023: the OTP-for-registration setting is honoured", () => {
	it("enabled: the user waits for a PIN (no activation, no wallet) and the PIN is mailed", async () => {
		db.usecase = { registration: "enable", otpRegistration: "enable" };
		const r = await register();
		expect(r.status).toBe(201);
		expect(r.body.msg).toMatch(/please visit your mail to verify your account/);
		expect(r.body.data).toBe("enable");
		expect(db.users).toHaveLength(1);
		expect(db.users[0].token).toMatch(/^\d{5}$/);
		expect(db.users[0].isEmailVerified).toBeUndefined();
		expect(db.users[0].status).toBeUndefined();
		expect(db.wallets).toHaveLength(0);
		expect(db.mail).toHaveBeenCalledTimes(1);
		expect(db.mail.mock.calls[0][0]).toMatchObject({
			email: "ada@x.test",
			token: db.users[0].token,
		});
	});

	it("not enabled: the user is activated at once and gets a wallet", async () => {
		const r = await register();
		expect(r.status).toBe(201);
		expect(r.body.msg).toMatch(/please login to continue/);
		expect(db.users[0]).toMatchObject({
			isEmailVerified: true,
			status: true,
			statusText: "activated",
		});
		expect(db.users[0].token).toBeUndefined();
		expect(db.wallets).toHaveLength(1);
		expect(db.mail).not.toHaveBeenCalled();
	});
});

describe("ISS-0042: the server holds a new password to the rule the form states", () => {
	it.each([
		["too short", "Ab1!"],
		["six characters (the old floor)", "Abc1!x"],
		["no number", "Abcdefgh!"],
		["no special character", "Abcdefg1"],
	])(
		"refuses %s, says the rule, and does not echo the password back",
		async (_what, password) => {
			const r = await register({ password });
			expect(r.status).toBe(400);
			expect(r.body.error).toEqual([{ msg: PASSWORD_RULE, param: "password" }]);
			expect(JSON.stringify(r.body)).not.toContain(password);
			expect(db.users).toHaveLength(0);
		}
	);

	it("accepts eight characters with a number and a special character, whatever the letter case", async () => {
		expect((await register({ password: "lowercase1!" })).status).toBe(201);
	});
});

describe("admin notifications", () => {
	it("exclude only what ADMIN_NOTIFY_EXCLUDE lists (nothing by default, no hard-coded person)", async () => {
		await register();
		expect(db.userFind.mock.calls[0][0]).toEqual([]);
		db.userFind.mockClear();
		vi.stubEnv("ADMIN_NOTIFY_EXCLUDE", "a@x.test, b@x.test ");
		await register();
		expect(db.userFind.mock.calls[0][0]).toEqual(["a@x.test", "b@x.test"]);
	});
});

describe("ISS-0009: a failed registration removes the Monnify account it created", () => {
	it("uses the access token it fetched (the catch could not see it), and removes the user", async () => {
		vi.stubEnv("MONNIFY_API_KEY", "key");
		vi.stubEnv("MONNIFY_SECRET_KEY", "secret");
		vi.stubEnv("MONNIFY_API_ENDPOINT", "https://monnify.test");
		vi.stubEnv("MONNIFY_CONTRACT_CODE", "code");
		db.axiosPost.mockImplementation(async (url: string) =>
			url.includes("auth/login")
				? { data: { responseBody: { accessToken: "tok-123" } } }
				: {
						data: {
							responseMessage: "success",
							responseBody: { accountNumber: "1" },
						},
					}
		);
		db.userFind.mockRejectedValue(new Error("boom")); // fails AFTER the reserved account exists
		const r = await register();
		expect(r.status).toBe(500);
		expect(r.body.error[0].msg).toBe("Server Error: boom"); // not "monnifyAccessToken is not defined"
		expect(db.axiosDelete).toHaveBeenCalledTimes(1);
		expect(db.axiosDelete.mock.calls[0][0]).toContain(
			"/reserved-accounts/reference/"
		);
		expect(db.axiosDelete.mock.calls[0][1].headers.Authorization).toBe(
			"Bearer tok-123"
		);
		expect(db.userDelete).toHaveBeenCalledWith("u-new");
	});
});

// ISS-0072: the server log never holds what identifies a person or what would let someone act as the app.
describe("ISS-0072: registration with the BVN check logs no identity data and no token", () => {
	const secrets = [
		body.bvn,
		body.dateOfBirth,
		body.telephone,
		"tok-secret-123",
	];
	let written: string[];
	beforeEach(() => {
		written = [];
		const keep = (...parts: unknown[]) =>
			void written.push(inspect(parts, { depth: 10 }));
		vi.spyOn(console, "log").mockImplementation(keep);
		vi.spyOn(console, "error").mockImplementation(keep);
		vi.stubEnv("LOG_LEVEL", "debug");
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("MONNIFY_API_KEY", "key");
		vi.stubEnv("MONNIFY_SECRET_KEY", "secret");
		vi.stubEnv("MONNIFY_API_ENDPOINT", "https://monnify.test");
		vi.stubEnv("MONNIFY_CONTRACT_CODE", "code");
	});
	afterEach(() => vi.restoreAllMocks());

	/** what axios gives back and throws: the request is inside, headers and body and all */
	const request = {
		headers: { Authorization: "Bearer tok-secret-123" },
		data: JSON.stringify({
			bvn: body.bvn,
			dateOfBirth: body.dateOfBirth,
			mobileNo: body.telephone,
		}),
	};
	const monnify = (bvnCheck: () => Promise<unknown>) =>
		db.axiosPost.mockImplementation(async (url: string) => {
			if (url.includes("auth/login"))
				return {
					data: { responseBody: { accessToken: "tok-secret-123" } },
				};
			if (url.includes("bvn-details-match")) return bvnCheck();
			return {
				config: request,
				data: {
					responseMessage: "success",
					responseBody: { accountNumber: "1" },
				},
			};
		});
	const leaked = () =>
		secrets.filter(secret => written.join("\n").includes(secret));

	it("when the check passes and the account is created", async () => {
		monnify(async () => ({ config: request, data: { responseCode: "00" } }));
		expect((await register()).status).toBe(201);
		expect(leaked()).toEqual([]);
	});

	it("when the BVN is refused", async () => {
		monnify(async () => ({
			config: request,
			data: { responseCode: "99", responseMessage: "no match" },
		}));
		expect((await register()).status).toBe(400);
		expect(leaked()).toEqual([]);
	});

	it("when the check itself fails", async () => {
		monnify(async () => {
			throw Object.assign(new Error("Request failed"), {
				config: request,
				response: { status: 500, data: { responseCode: "99" } },
			});
		});
		expect((await register()).status).toBe(500);
		expect(written.join("\n")).toContain("bvn.check_failed");
		expect(leaked()).toEqual([]);
	});
});
