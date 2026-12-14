import { Readable } from "node:stream";

import type { IDisposable } from "../common/lifecycle.ts";

/** The part of Node's internal `ReadableState` the shim reads; `ended` has no public getter. */
interface ILegacyReadableState {
    destroyed: boolean;
    readonly ended: boolean;
    readonly endEmitted: boolean;
    readonly closed: boolean;
    readonly errored: Error | null;
}

let installation: IDisposable | undefined;

/**
 * Restores the pre-26.1 `Readable.prototype.resume()` for one legacy state (#1376). Node 26.1 made `resume()` on a
 * destroyed stream a no-op (nodejs/node#62557; reverted for 24.x, kept for 26). `fd-slicer@1.1.0`, bundled into
 * extensions by `yauzl@2`, `yauzl` 3.0–3.3.0 and `extract-zip@2`, sets `stream.destroyed = true` by hand right
 * before `push(null)` while its buffer is not drained, so a pipe paused by backpressure never flows again:
 * unzipping hangs forever without an error (`fwcd.kotlin`, TabNine, `redhat.vscode-xml` without a JDK).
 *
 * Only that state is touched: `destroyed` set, EOF queued, `end` not emitted, not closed, no error. For the call the
 * flag is lifted and put back, which is exactly the Node ≤ 26.0 behaviour; everything else goes to the original.
 * Installed in the extension host and run-as-node only, never in the editor process.
 *
 * Remove the shim when the canaries in `legacyStreamResumeShim.canary.test.ts` turn red: Node fixed it itself.
 *
 * Idempotent: a repeated call returns the installation in place. Disposing restores the original `resume`.
 */
export function installLegacyStreamResumeShim(): IDisposable {
    if (installation !== undefined) return installation;
    // Called back with `.call(this)` below: taking the method off the prototype is the point.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = Readable.prototype.resume;
    Readable.prototype.resume = function (this: Readable): Readable {
        const state = (this as unknown as { _readableState: ILegacyReadableState })._readableState;
        if (state.destroyed && state.ended && !state.endEmitted && !state.closed && state.errored === null) {
            state.destroyed = false;
            try {
                return original.call(this);
            } finally {
                state.destroyed = true;
            }
        }
        return original.call(this);
    };
    const current: IDisposable = {
        dispose: () => {
            if (installation !== current) return;
            Readable.prototype.resume = original;
            installation = undefined;
        },
    };
    installation = current;
    return current;
}
