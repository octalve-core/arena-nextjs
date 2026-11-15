const PLACEHOLDERS = new Set(["", "change-me", "changeme", "secret"]);

/**
 * Fails closed in production when the JWT secret is missing, a placeholder or
 * short: a guessable secret would let anyone mint valid session tokens.
 * Throws a plain Error; the API dispatcher turns it into a 500.
 */
export const assertServerConfig = (env: NodeJS.ProcessEnv = process.env) => {
	if (env.NODE_ENV !== "production") return;
	const secret = env.ACCESS_TOKEN_SECRET ?? "";
	if (PLACEHOLDERS.has(secret.toLowerCase()) || secret.length < 32) {
		throw new Error(
			"Server misconfigured: ACCESS_TOKEN_SECRET must be set to a random value of at least 32 characters"
		);
	}
};
