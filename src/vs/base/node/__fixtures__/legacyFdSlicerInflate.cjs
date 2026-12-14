"use strict";

/**
 * The hang from #1376 in miniature: a stream shaped like `fd-slicer@1.1.0` `ReadStream` (bundled by `yauzl@2`,
 * `yauzl` 3.0–3.3.0 and `extract-zip@2`) piped through `zlib.createInflateRaw()` into a slow writer, the way
 * yauzl hands a deflated zip entry to `pipe(fs.createWriteStream(...))`.
 *
 * On the last chunk fd-slicer sets `this.destroyed = true` by hand and calls `push(null)` while the buffer is
 * not drained yet. Since Node 26.1 (nodejs/node#62557) `resume()` on a destroyed stream is a no-op, so once
 * backpressure pauses the pipe, `drain` → `resume()` does nothing and the pipeline stands forever without an error.
 *
 * Plain CommonJS: the extension-host fixture and the run-as-node script require it as is.
 */
const { Readable, Writable } = require("node:stream");
const zlib = require("node:zlib");

/** fd-slicer's `_read` over an in-memory "file": async reads, the hand-set `destroyed` before EOF. */
class LegacySlicerStream extends Readable {
    constructor(source) {
        super();
        this.source = source;
        this.pos = 0;
    }

    _read(n) {
        if (this.destroyed) return;
        const toRead = Math.min(this.readableHighWaterMark, n);
        setImmediate(() => {
            if (this.destroyed) return;
            const chunk = this.source.subarray(this.pos, this.pos + toRead);
            if (chunk.length === 0) {
                this.destroyed = true;
                this.push(null);
                return;
            }
            this.pos += chunk.length;
            this.push(chunk);
        });
    }
}

const PAYLOAD_BYTES = 256 * 1024;

/**
 * Inflates 256 KB of incompressible data through the legacy stream into a writer that takes one small chunk per
 * tick. Resolves `"done"` when every byte arrived, `"hang"` when nothing finished within `timeoutMs`.
 */
function runLegacyInflate(timeoutMs) {
    const payload = Buffer.alloc(PAYLOAD_BYTES);
    // Deterministic noise (xorshift): random-looking enough that deflate can't shrink it below the stream buffers.
    let x = 0x2545f491;
    for (let i = 0; i < payload.length; i++) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        payload[i] = x & 0xff;
    }
    const source = new LegacySlicerStream(zlib.deflateRawSync(payload));
    let received = 0;
    const sink = new Writable({
        highWaterMark: 1024,
        write(chunk, _encoding, callback) {
            received += chunk.length;
            setImmediate(callback);
        },
    });
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            resolve("hang");
        }, timeoutMs);
        sink.on("finish", () => {
            clearTimeout(timer);
            resolve(received === PAYLOAD_BYTES ? "done" : `short:${received}`);
        });
        source.pipe(zlib.createInflateRaw()).pipe(sink);
    });
}

module.exports = { runLegacyInflate };

// Run as a script (`node legacyFdSlicerInflate.cjs`, or a run-as-node child): prints the outcome.
// run-as-node loads scripts through `import()`, so `require.main === module` is false there.
if (process.argv[1] === __filename) {
    void runLegacyInflate(5000).then((outcome) => {
        process.stdout.write(`${outcome}\n`);
    });
}
