import { toast } from "react-toastify";

/** Put a text on the clipboard and say so. A browser may refuse, and has no clipboard at all on a plain http page. */
export const copy = async (text: string) => {
	try {
		await navigator.clipboard.writeText(text);
		toast.info("Copied", { autoClose: 2000 });
	} catch (err) {
		toast.warn(`Could not copy: ${err}`, { autoClose: 2000 });
	}
};
