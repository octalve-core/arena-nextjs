import jwt from "jsonwebtoken";

/**
 * Who a request counts against for the rate limit. A signed-in person counts as themselves, so several people
 * behind one office or mobile address no longer use up each other's calls; anyone else (visitors, a bad or
 * expired token) counts by address, so login, registration and code guessing stay as strict as before. A token
 * is only believed when its signature checks out: sending somebody else's id, or a made-up one, only moves a
 * caller back to their address.
 */
export const rateLimitKey = (req: {
	ip: string;
	header: (name: string) => string | undefined | null;
}): string => {
	const token = req.header("Authorization");
	const secret = process.env.ACCESS_TOKEN_SECRET;
	// the web app sends the raw token; an API key is sent as "Bearer <key>" and is not a JWT
	if (token && secret && token.split(".").length === 3) {
		try {
			const payload: any = jwt.verify(token, secret);
			if (payload?.id) return `user:${payload.id}`;
		} catch {
			// not a valid token: counted by address below
		}
	}
	return `ip:${req.ip}`;
};
