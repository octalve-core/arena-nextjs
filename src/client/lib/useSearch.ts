import { useContext, useEffect, useRef } from "react";
import { GlobalState } from "../store/Context";

/**
 * A list's search box: `find` runs once the typing pauses, and an empty box shows the whole list again, whether it was
 * emptied with its X or with the keyboard, and even when the answer to the last text comes in after that (ISS-0083).
 */
export const useSearch = (text: string, find: () => Promise<unknown>) => {
	const { getReload } = useContext(GlobalState);
	const latest = useRef("");

	useEffect(() => {
		const before = latest.current;
		latest.current = text;
		if (!text) {
			if (before) getReload();
			return;
		}
		const pause = setTimeout(async () => {
			await find();
			if (!latest.current) getReload();
		}, 300);
		return () => clearTimeout(pause);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [text]);
};
