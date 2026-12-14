import { Readable } from "node:stream";

/**
 * The deterministic fd-slicer state: data in the buffer, paused, `destroyed = true` by hand, then `push(null)`.
 * `chunks` collects what `data` delivers; `ended` flips on `end`.
 */
export function legacyDestroyedStream(): { stream: Readable; chunks: string[]; ended: () => boolean } {
    const stream = new Readable({ read: () => undefined });
    stream.push("tail");
    stream.pause();
    stream.destroyed = true;
    stream.push(null);
    const chunks: string[] = [];
    let ended = false;
    stream.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
    stream.on("end", () => {
        ended = true;
    });
    return { stream, chunks, ended: () => ended };
}

/** Lets `resume()`'s `nextTick` and the following `data`/`end` emission run. */
export function settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 20));
}
