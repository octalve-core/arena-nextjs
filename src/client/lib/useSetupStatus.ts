import { useEffect, useState } from "react";
import axios from "axios";

export interface SetupStatus {
	/** No agent exists yet, so the site still has to be set up. */
	needed: boolean;
	/** Who may run setup here: with a token, with nothing (developer machine), or nobody. */
	access: "token" | "open" | "disabled";
	reason?: "no-token" | "token-too-short";
}

/** `null` while loading or if the server cannot say (the UI then simply offers nothing extra). */
export function useSetupStatus(): SetupStatus | null {
	const [status, setStatus] = useState<SetupStatus | null>(null);
	useEffect(() => {
		let live = true;
		axios
			.get("/api/v1/setup")
			.then(res => live && setStatus(res.data?.data ?? null))
			.catch(() => {});
		return () => {
			live = false;
		};
	}, []);
	return status;
}
