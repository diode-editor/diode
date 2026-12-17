import { describe, expect, it } from "vitest";

import TelemetryReporter from "./telemetryReporter.ts";

describe("TelemetryReporter (null object for the vendored Merge Conflict and GitHub Authentication)", () => {
    it("takes events, error events and disposal without throwing", async () => {
        const reporter = new TelemetryReporter(undefined);
        expect(() => {
            reporter.sendTelemetryEvent("mergeMarkers.accept", { resolution: "incoming" }, { count: 1 });
            reporter.sendTelemetryErrorEvent("login", { reason: "cancelled" });
        }).not.toThrow();
        await expect(reporter.dispose()).resolves.toBeUndefined();
        expect(reporter.aiKey).toBeUndefined();
    });
});
