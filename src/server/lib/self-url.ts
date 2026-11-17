/**
 * The address this server uses to call its own API (the catalogue endpoints under /api/v1/direct/*).
 *
 * It used to be built from the request's Host header, forced to https unless the host contained "localhost".
 * That failed on any IP address or non-TLS host, and it let a caller point the server's outgoing request (which
 * carries their token) at any host they put in the header (ISS-0028). The address now comes from configuration:
 * BACKEND_ENDPOINT (the site's own origin, see docs/DEPLOYMENT.md), else this process on the loopback address.
 */
export function selfOrigin(
	env: Record<string, string | undefined> = process.env
): string {
	const configured = env.BACKEND_ENDPOINT?.trim();
	if (configured) return configured.replace(/\/+$/, "");
	return `http://127.0.0.1:${env.PORT || 3000}`;
}

export const selfApiUrl = (path: string): string =>
	`${selfOrigin()}${path.startsWith("/") ? path : `/${path}`}`;
