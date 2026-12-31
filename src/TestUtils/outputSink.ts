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
            // `split` always gives one piece more than there are newlines: the last one is the unfinished line.
            pending.set(channel, lines[lines.length - 1]);
            for (const line of lines.slice(0, -1)) append(channel, label, "info", line);
        },
        /* v8 ignore start -- test helper: no test asks to list, reveal, clear or hide the channel */
        registerLog: () => undefined,
        show: () => undefined,
        clear: () => undefined,
        hide: () => undefined,
        /* v8 ignore stop */
    };
}
