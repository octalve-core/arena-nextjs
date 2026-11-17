/**
 * Legacy `REACT_APP_X` variables become `NEXT_PUBLIC_X` when the latter is unset (ADR 0008), so an env file from
 * the old app keeps working at cutover. Returns the mapped values and the legacy names used, so the build can warn.
 */
export function mapLegacyPublicEnv(env: Record<string, string | undefined>): {
	mapped: Record<string, string>;
	legacyNames: string[];
} {
	const mapped: Record<string, string> = {};
	const legacyNames: string[] = [];
	for (const key of Object.keys(env)) {
		if (!key.startsWith("REACT_APP_")) continue;
		const target = `NEXT_PUBLIC_${key.slice("REACT_APP_".length)}`;
		if (env[target] !== undefined || env[key] === undefined) continue;
		mapped[target] = env[key] as string;
		legacyNames.push(key);
	}
	return { mapped, legacyNames };
}

export const legacyEnvWarning = (names: string[]): string =>
	`[env] Deprecated: ${names.length} REACT_APP_* variable${names.length === 1 ? " is" : "s are"} being mapped to NEXT_PUBLIC_*: ${names.join(", ")}. ` +
	"Rename them in your env file; this fallback will be removed once the legacy deployments have migrated (ADR 0008).";
