import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";

import { formatBadge } from "./containerBadge.ts";
import type { IViewContainerSnapshot } from "./viewsService.ts";

const ACTIVE_MARK = "●";

/**
 * The container switcher under the sidebar title — our stand-in for the activity bar (deviation:
 * upstream switches viewlets with the activity bar icons, a terminal has no room for that column).
 * Lists only sidebar containers: the panel and the auxiliary bar have their own tabs. The container's
 * icon goes before its name (the menu's icon column holds the active mark), its badge on the right.
 */
export function containerSwitcherEntries(
    containers: readonly IViewContainerSnapshot[],
    activeId: string | null,
    icons: IProductIconService,
    open: (containerId: string) => void,
): MenuEntry[] {
    const listed = containers
        .filter((container) => container.location === "sidebar")
        // `""` — the codicon has no Unicode form.
        .map((container) => ({ container, glyph: container.icon === undefined ? "" : icons.glyph(container.icon) }));
    // The icon column exists only when some row has an icon; the others are blank in it, so the names line up.
    const hasIcons = listed.some(({ glyph }) => glyph !== "");
    return listed.map(({ container, glyph }) => {
        const name = container.label ?? switcherLabel(container.title);
        return {
            label: hasIcons ? `${glyph || " "} ${name}` : name,
            // A blank icon keeps the labels in one column with the marked row.
            icon: container.id === activeId ? ACTIVE_MARK : " ",
            shortcut: formatBadge(container.badge) ?? undefined,
            onSelect: () => {
                open(container.id);
            },
        };
    });
}

/**
 * Built-in container titles are stored upper-case, as upstream shows them (CSS `text-transform`); a
 * menu reads better in title case. A title with lower-case letters is already its author's casing
 * (a generated container carries its view's title) and stays as is.
 */
export function switcherLabel(title: string): string {
    if (title !== title.toUpperCase()) return title;
    return title
        .toLowerCase()
        .replace(/(^|\s)(\S)/g, (_match, space: string, letter: string) => space + letter.toUpperCase());
}
