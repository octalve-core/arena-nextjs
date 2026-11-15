import { describe, expect, it } from "vitest";
import { assertServerConfig } from "@/server/lib/config";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe("assertServerConfig", () => {
	it("does nothing outside production", () => {
		expect(() =>
			assertServerConfig(env({ NODE_ENV: "development" }))
		).not.toThrow();
	});

	it.each(["", "change-me", "short-secret"])(
		"rejects %j as the production JWT secret",
		secret => {
			expect(() =>
				assertServerConfig(
					env({ NODE_ENV: "production", ACCESS_TOKEN_SECRET: secret })
				)
			).toThrow(/ACCESS_TOKEN_SECRET/);
		}
	);

	it("accepts a long random secret", () => {
		expect(() =>
			assertServerConfig(
				env({ NODE_ENV: "production", ACCESS_TOKEN_SECRET: "a".repeat(40) })
			)
		).not.toThrow();
	});
});
