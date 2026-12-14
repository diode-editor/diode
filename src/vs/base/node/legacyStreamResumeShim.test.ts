import { Readable } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { runLegacyInflate } from "./__fixtures__/legacyFdSlicerInflate.ts";
import { legacyDestroyedStream, settle } from "./legacyStreamResumeShim.testUtils.ts";
import { installLegacyStreamResumeShim } from "./legacyStreamResumeShim.ts";

const originalResume = Readable.prototype.resume;

/** Buffered data, paused, EOF queued: the start of every state the shim must leave alone. */
function pausedAtEof(): Readable {
    const stream = new Readable({ read: () => undefined, autoDestroy: false });
    stream.push("tail");
    stream.pause();
    stream.push(null);
    return stream;
}

describe("installLegacyStreamResumeShim", () => {
    afterEach(() => {
        installLegacyStreamResumeShim().dispose();
    });

    it("the hand-destroyed stream delivers its tail and ends, and stays destroyed", async () => {
        installLegacyStreamResumeShim();
        const { stream, chunks, ended } = legacyDestroyedStream();
        expect(stream.resume()).toBe(stream);
        await settle();
        expect(chunks).toEqual(["tail"]);
        expect(ended()).toBe(true);
        expect(stream.destroyed).toBe(true);
    });

    it("an fd-slicer-like stream inflated into a slow writer completes", async () => {
        installLegacyStreamResumeShim();
        expect(await runLegacyInflate(5000)).toBe("done");
    });

    it("a stream destroyed with an error stays paused", () => {
        installLegacyStreamResumeShim();
        // A slow `_destroy` keeps the stream unclosed: only `errored` tells this state from the legacy one.
        const stream = new Readable({
            read: () => undefined,
            destroy: (error, callback) => {
                setTimeout(() => {
                    callback(error);
                }, 50);
            },
        });
        stream.push("tail");
        stream.pause();
        stream.push(null);
        stream.on("error", () => undefined);
        stream.destroy(new Error("boom"));
        expect(stream.closed).toBe(false);
        stream.resume();
        expect(stream.readableFlowing).toBe(false);
    });

    it("a stream destroyed before EOF stays paused", () => {
        installLegacyStreamResumeShim();
        const stream = new Readable({ read: () => undefined });
        stream.push("tail");
        stream.pause();
        stream.destroyed = true;
        stream.resume();
        expect(stream.readableFlowing).toBe(false);
    });

    it("a stream that already emitted end stays paused", async () => {
        installLegacyStreamResumeShim();
        const stream = pausedAtEof();
        stream.resume();
        await settle();
        expect(stream.readableEnded).toBe(true);
        stream.pause();
        stream.destroyed = true;
        stream.resume();
        expect(stream.readableFlowing).toBe(false);
    });

    it("a closed stream stays paused", async () => {
        installLegacyStreamResumeShim();
        const stream = pausedAtEof();
        stream.destroy();
        await settle();
        expect(stream.closed).toBe(true);
        stream.resume();
        expect(stream.readableFlowing).toBe(false);
    });

    it("a live stream resumes as usual", () => {
        installLegacyStreamResumeShim();
        const stream = pausedAtEof();
        expect(stream.resume()).toBe(stream);
        expect(stream.readableFlowing).toBe(true);
    });

    it("a repeated installation is a no-op, and dispose restores the original resume", () => {
        const first = installLegacyStreamResumeShim();
        const shimmed = Readable.prototype.resume;
        expect(shimmed).not.toBe(originalResume);
        expect(installLegacyStreamResumeShim()).toBe(first);
        expect(Readable.prototype.resume).toBe(shimmed);
        first.dispose();
        expect(Readable.prototype.resume).toBe(originalResume);
    });

    it("a stale installation's dispose leaves a newer one in place", () => {
        const stale = installLegacyStreamResumeShim();
        stale.dispose();
        installLegacyStreamResumeShim();
        const shimmed = Readable.prototype.resume;
        stale.dispose();
        expect(Readable.prototype.resume).toBe(shimmed);
    });
});
