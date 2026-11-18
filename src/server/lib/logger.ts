/**
 * One JSON object per line on stdout (info, warn) or stderr (error): what a hosting platform's log search and
 * alerting read without a parser. Nothing here ever receives a request body, a header, a query string or a token;
 * callers pass only the fields named in `LogFields`.
 *
 * `LOG_LEVEL`: `debug` | `info` (default) | `warn` | `error` | `silent`. Tests run silent unless asked.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogFields {
	requestId?: string;
	method?: string;
	path?: string;
	status?: number;
	ms?: number;
	userId?: string;
	channel?: string;
	error?: string;
	stack?: string;
	[more: string]: unknown;
}

const ORDER: Record<LogLevel | "silent", number> = {
	debug: 10,
	info: 20,
	warn: 30,
	error: 40,
	silent: 99,
};

export const logThreshold = (
	env: Record<string, string | undefined> = process.env
): number => {
	const asked = env.LOG_LEVEL?.trim().toLowerCase() as keyof typeof ORDER;
	if (asked && asked in ORDER) return ORDER[asked];
	return env.VITEST ? ORDER.silent : ORDER.info;
};

/** The line that would be written (or null when the level is below the threshold). Pure, so it can be tested. */
export const formatLog = (
	level: LogLevel,
	event: string,
	fields: LogFields = {},
	env: Record<string, string | undefined> = process.env,
	now: () => Date = () => new Date()
): string | null => {
	if (ORDER[level] < logThreshold(env)) return null;
	return JSON.stringify({
		ts: now().toISOString(),
		level,
		event,
		...fields,
	});
};

export const log = (level: LogLevel, event: string, fields?: LogFields) => {
	const line = formatLog(level, event, fields);
	if (line === null) return;
	(level === "error" ? console.error : console.log)(line);
};

/** An unexpected failure, as a log line (the message and the stack; never the request). */
export const logError = (
	event: string,
	error: unknown,
	fields: LogFields = {}
) => {
	const e = error as { message?: string; stack?: string } | undefined;
	log("error", event, {
		...fields,
		error: e?.message ?? String(error),
		stack: e?.stack,
	});
};
