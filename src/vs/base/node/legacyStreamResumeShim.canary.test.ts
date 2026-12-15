import { describe, expect, it } from "vitest";

import { runLegacyInflate } from "./__fixtures__/legacyFdSlicerInflate.ts";
import { legacyDestroyedStream, settle } from "./legacyStreamResumeShim.testUtils.ts";

// Canaries for the Node bug the shim works around (#1376, nodejs/node#62557): plain Node, no shim installed.
// A canary turned red means Node fixed `resume()` on a hand-destroyed stream: delete legacyStreamResumeShim.ts,
// its installation in the extension host and run-as-node, these canaries and the integration tests.
describe("Node canary — resume() on a hand-destroyed stream is still a no-op", () => {
    it("the buffered tail never arrives and the stream does not flow", async () => {
        const { stream, chunks, ended } = legacyDestroyedStream();
        stream.resume();
        await settle();
        expect(chunks).toEqual([]);
        expect(ended()).toBe(false);
        expect(stream.readableFlowing).not.toBe(true);
    });

    it("an fd-slicer-like stream inflated into a slow writer hangs", async () => {
        expect(await runLegacyInflate(1000)).toBe("hang");
    });
});
