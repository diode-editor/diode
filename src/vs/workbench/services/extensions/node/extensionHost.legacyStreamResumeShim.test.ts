import { describe, expect, it } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";

describe("ExtensionHost — legacy fd-slicer unzipping on Node 26 (#1376)", () => {
    // Red ("hang") when `installLegacyStreamResumeShim()` is dropped from `runExtensionHostSubprocess()`.
    it("an extension inflating through an fd-slicer-like stream finishes", async () => {
        const harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.legacyUnzip", "unzipsWithLegacyFdSlicer.cjs")],
        });
        try {
            expect(await harness.commandRegistry.execute("test.legacyUnzip.run")).toBe("done");
        } finally {
            await harness.dispose();
        }
    }, 30_000);
});
