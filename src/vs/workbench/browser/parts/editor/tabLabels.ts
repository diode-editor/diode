import * as path from "node:path";

import type { Uri } from "../../../../base/common/uri.ts";

import type { IEditorPane } from "./iEditorPane.ts";

/**
 * A deliberate deviation from upstream (the maintainer's call): VS Code shows deletion only with
 * strikethrough (SGR 9), which not every terminal renders.
 */
export const DELETED_TAB_SUFFIX = " (deleted)";

/**
 * Same-named files get the shortest distinguishing path suffix (like VS Code). Shared by the tab
 * strip and the Ctrl+Tab overlay: the lists are ordered differently, but the names must match.
 */
export function computeTabLabels(
    editors: readonly IEditorPane[],
    displayName: (editor: IEditorPane) => string,
): string[] {
    const names = editors.map((editor) => displayName(editor));
    const groups = new Map<string, number[]>();
    names.forEach((name, i) => {
        const arr = groups.get(name);
        if (arr) arr.push(i);
        else groups.set(name, [i]);
    });

    const labels = [...names];
    for (const indices of groups.values()) {
        if (indices.length < 2) continue;
        const dirs = indices.map((i) => folderSegments(editors[i].uri));
        const maxK = Math.max(0, ...dirs.map((d) => d.length));
        indices.forEach((editorIndex, a) => {
            // Same-named resources usually differ by path (a group dedupes by uri), so the loop finds a unique tail
            // by k = maxK at the latest; ones that differ only past the path (a query) keep the bare name.
            for (let k = 1; k <= maxK; k++) {
                const mine = dirs[a].slice(-k).join(path.sep);
                const collision = dirs.some((d, b) => b !== a && d.slice(-k).join(path.sep) === mine);
                if (!collision) {
                    labels[editorIndex] = `${names[editorIndex]} — ${mine}`;
                    return;
                }
            }
        });
    }
    // Appended after the distinguishing suffix: same-named files are told apart by path, not by deletion.
    return labels.map((label, i) => (editors[i].isOrphaned === true ? label + DELETED_TAB_SUFFIX : label));
}

/**
 * The folders of the resource's path, outermost first. A non-file resource starts with its scheme: when the whole
 * path matches a file's (`file:///x/a.txt` and `memfs:/x/a.txt`), the scheme is what tells them apart. Gated on the
 * scheme, not on "path is non-empty": `fsPath` of a non-file scheme returns garbage instead of throwing.
 */
function folderSegments(uri: Uri): string[] {
    // The path is already absolute: Uri.file goes through path.resolve.
    if (uri.scheme === "file") return path.dirname(uri.fsPath).split(path.sep).filter(Boolean);
    return [`${uri.scheme}:`, ...uri.path.split("/").slice(0, -1).filter(Boolean)];
}
