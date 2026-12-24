import { numberWithCommas } from "@/shared/format";

/**
 * "0 times", "1 time", "1,200 times": the counts on the statistics tables. Zero is written out: the shared
 * `numberWithCommas` of the store renders nothing for it, which left "( times)" on screen (ISS-0077).
 */
export const timesLabel = (count: unknown): string => {
	const n = Number(count) || 0;
	return `${numberWithCommas(n)} time${n === 1 ? "" : "s"}`;
};
