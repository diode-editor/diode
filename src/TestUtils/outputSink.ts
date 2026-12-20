import type { IOutputSink } from "../vs/workbench/api/common/iExtensionWindowSinks.ts";

/**
 * An output sink that only collects lines: the tests read the server's channel, nothing reveals, clears or hides it.
 * A plain channel's text (language clients write their trace there) comes in as `info` lines, split on `\n`.
 */
export function appendOnlyOutputSink(append: IOutputSink["append"]): IOutputSink {
    const pending = new Map<string, string>();
    return {
        append,
        write: (channel, label, _languageId, value) => {
            const lines = ((pending.get(channel) ?? "") + value).split("\n");
            pending.set(channel, lines.pop() ?? "");
            for (const line of lines) append(channel, label, "info", line);
        },
        /* v8 ignore start -- test helper: no test asks to reveal, clear or hide the channel */
        show: () => undefined,
        clear: () => undefined,
        hide: () => undefined,
        /* v8 ignore stop */
    };
}
