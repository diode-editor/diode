import { posix, win32 } from "node:path";

import { OperatingSystem } from "../../../../base/common/platform.ts";

/**
 * Upstream `TerminalInstance._updateTitleProperties` for `TitleEventSource.Process`: what a tab shows of the
 * foreground process — the executable name of a path, else the first word (a program may rewrite its title).
 */
export function processTitle(os: OperatingSystem, title: string): string {
    if (os === OperatingSystem.Windows) return win32.parse(title).name;
    return title.startsWith("/") ? posix.basename(title) : title.split(" ", 1)[0];
}
