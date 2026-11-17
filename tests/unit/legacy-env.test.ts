import { describe, expect, it } from "vitest";
import { legacyEnvWarning, mapLegacyPublicEnv } from "@/shared/legacy-env";

describe("mapLegacyPublicEnv (ADR 0008)", () => {
	it("maps REACT_APP_X to NEXT_PUBLIC_X and reports which legacy names were used", () => {
		const { mapped, legacyNames } = mapLegacyPublicEnv({
			REACT_APP_AGENT_NAME: "DataArena",
			REACT_APP_BASE_URL: "",
			UNRELATED: "x",
		});
		expect(mapped).toEqual({
			NEXT_PUBLIC_AGENT_NAME: "DataArena",
			NEXT_PUBLIC_BASE_URL: "",
		});
		expect(legacyNames).toEqual(["REACT_APP_AGENT_NAME", "REACT_APP_BASE_URL"]);
	});

	it("NEXT_PUBLIC_X wins over REACT_APP_X, and then there is nothing to warn about", () => {
		const { mapped, legacyNames } = mapLegacyPublicEnv({
			REACT_APP_AGENT_NAME: "Old",
			NEXT_PUBLIC_AGENT_NAME: "New",
		});
		expect(mapped).toEqual({});
		expect(legacyNames).toEqual([]);
	});

	it("an env file with no legacy names maps nothing", () => {
		expect(mapLegacyPublicEnv({ NEXT_PUBLIC_A: "1", MONGO_URL: "x" })).toEqual({
			mapped: {},
			legacyNames: [],
		});
	});

	it("the warning names every variable and points at the ADR", () => {
		const text = legacyEnvWarning(["REACT_APP_A", "REACT_APP_B"]);
		expect(text).toContain("REACT_APP_A, REACT_APP_B");
		expect(text).toContain("2 REACT_APP_* variables are");
		expect(text).toContain("ADR 0008");
		expect(legacyEnvWarning(["REACT_APP_A"])).toContain(
			"1 REACT_APP_* variable is"
		);
	});
});
