import NodeCache from "node-cache";

// In-process cache (the legacy `client` export from Server.js). It is per
// server instance: fine for a single Node process, not shared across
// serverless instances. See docs/open-items.md.
const globalCache = globalThis as unknown as { __arenaCache?: NodeCache };

export const client: NodeCache = (globalCache.__arenaCache ??= new NodeCache());
