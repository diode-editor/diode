import type { IOutputSink } from "../vs/workbench/api/common/iExtensionWindowSinks.ts";

/** An output sink that only collects lines: the tests read the server's channel, nothing reveals, clears or hides it. */
export function appendOnlyOutputSink(append: IOutputSink["append"]): IOutputSink {
    return {
        append,
        /* v8 ignore start -- test helper: no test asks to reveal, clear or hide the channel */
        show: () => undefined,
        clear: () => undefined,
        hide: () => undefined,
        /* v8 ignore stop */
    };
}
