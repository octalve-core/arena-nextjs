import { randomUUID } from "node:crypto";

/**
 * The id that ties a request to its log lines and to the answer the person sees ("quote this when you contact
 * us"). An id sent by the caller or a proxy is kept only when it is short and plain (letters, digits, `-`, `_`,
 * `.`), so it cannot carry control characters or fill the logs; anything else is replaced.
 */
const PLAIN = /^[A-Za-z0-9._-]{8,64}$/;

export const requestIdOf = (
	incoming: string | null | undefined,
	make: () => string = randomUUID
): string => (incoming && PLAIN.test(incoming) ? incoming : make());
