import { describe, expect, it } from "vitest";

import { getExperimentationService, TargetPopulation } from "./tasClient.ts";

describe("tasClient (null experimentation service for the vendored GitHub Authentication)", () => {
    it("has no experiments to fetch: the initial fetch is already done", async () => {
        const telemetry = { setSharedProperty: () => undefined, postEvent: () => undefined };
        const service = getExperimentationService(
            "vscode.github-authentication",
            "0.0.2",
            TargetPopulation.Public,
            telemetry,
            {},
        );
        await expect(service.initialFetch).resolves.toBeUndefined();
    });

    it("keeps upstream's population values", () => {
        expect(TargetPopulation).toEqual({ Team: "team", Internal: "internal", Insiders: "insider", Public: "public" });
    });
});
