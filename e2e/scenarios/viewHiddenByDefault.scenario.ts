import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { explorerTitle } from "../helpers/explorerTitle.ts";
import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// `contributes.views[].visibility: "hidden"`: Build Cache is not in its container until the user turns it on in
// "⋯" → Views; both choices, on and off, survive a window reload.

const sampleDir = resolve(repoRoot, "e2e", "fixtures", "previewTabs");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-view-container");
const VIEW = "BUILD CACHE";

async function clickText(editor: ScenarioDriver, needle: string): Promise<void> {
    const frame = await editor.waitForText((t) => t.includes(needle));
    const cell = findTextCell(frame, needle);
    if (cell === null) throw new Error(`"${needle}" is not on screen`);
    await editor.click(cell.x + 1, cell.y);
}

/** The container's own "⋯" → Views; the caller picks an item. */
async function openViewsMenu(editor: ScenarioDriver): Promise<void> {
    const header = await editor.waitForNode("#viewContainerHeader-workbench-view-extension-buildTools");
    await editor.click(header.box.x + header.box.width - 2, header.box.y);
    await clickText(editor, "Views");
    await editor.waitForText((t) => t.includes(VIEW));
}

async function openContainer(editor: ScenarioDriver): Promise<void> {
    await editor.waitForReady();
    await clickText(editor, explorerTitle(sampleDir));
    await clickText(editor, "Build Tools");
    await editor.waitForText((t) => t.includes("//app:main") && t.includes("BUILD HISTORY"));
}

async function reload(editor: ScenarioDriver): Promise<void> {
    // The reloading window takes its socket along: the key gets no answer (docs/TESTING.md).
    await editor.sendKey("F9").catch(() => undefined);
    await editor.reconnect();
    // The window comes back with Explorer in the sidebar.
    await editor.waitForText((t) => t.includes("alpha.ts"), { timeoutMs: 60_000 });
    await openContainer(editor);
}

export default defineScenario({
    name: "view-hidden-by-default",
    title: "An extension view with visibility hidden: turned on from Views, the choice survives a reload",
    seedUserData: userData,
    open: [sampleDir],
    cols: 100,
    rows: 28,
    // Extension host and Reload Window: Linux only, like view-collapsed-default.
    skipOn: ["win32", "darwin"],
    userKeybindings: [{ key: "f9", command: "workbench.action.reloadWindow" }],
    async run(editor) {
        await editor.waitForText((t) => t.includes("alpha.ts"));
        await openContainer(editor);
        await editor.waitForText((t) => !t.includes(VIEW));
        await editor.capture("hidden");

        await openViewsMenu(editor);
        await editor.capture("views-menu");
        await clickText(editor, VIEW);
        await editor.waitForText((t) => t.includes(VIEW) && t.includes("cache-entry-1"));
        await editor.capture("shown");

        await reload(editor);
        await editor.waitForText((t) => t.includes(VIEW) && t.includes("cache-entry-1"));
        await editor.capture("shown-after-reload");

        // The section header shows the same name, so the menu item is picked from the keyboard: third of three.
        await openViewsMenu(editor);
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes(VIEW));

        await reload(editor);
        await editor.waitForText((t) => !t.includes(VIEW));
        await editor.capture("hidden-after-reload");
    },
});
