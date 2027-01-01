import { resolve } from "node:path";

import { CODICON_GLYPHS } from "../../src/vs/base/common/codicons.generated.ts";
import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `TreeItem.tooltip`: the mouse resting on a row of an extension's tree opens a popup under it after
// workbench.hover.delay; the next row's follows at once, leaving the rows closes it.
// `TreeDataProvider.resolveTreeItem`: the last row has neither a tooltip nor a command until it is hovered or opened.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-tree-tooltip");
const MARKDOWN_TIP = `Bold ${CODICON_GLYPHS.check ?? ""} docs`;

async function cellOf(editor: ScenarioDriver, needle: string): Promise<{ x: number; y: number }> {
    const cell = findTextCell(await editor.waitForText((t) => t.includes(needle), { timeoutMs: 15_000 }), needle);
    if (cell === null) throw new Error(`"${needle}" is not on screen`);
    return cell;
}

export default defineScenario({
    name: "extension-tree-tooltip",
    title: "Extension tree view: a row's tooltip under the mouse, a string, markdown and a resolved one",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        const section = await cellOf(editor, "TOOLTIPS");
        await editor.click(section.x, section.y);
        const first = await cellOf(editor, "string row");
        const second = await cellOf(editor, "markdown row");
        const hover = (x: number, y: number): Promise<void> =>
            editor.sendMouse({ action: "move", button: "none", x, y });

        await hover(first.x, first.y);
        await editor.waitForText((t) => t.includes("Plain tip"), { timeoutMs: 5000 });
        await editor.capture("string");

        await hover(second.x, second.y);
        await editor.waitForText((t) => t.includes(MARKDOWN_TIP) && !t.includes("Plain tip"), { timeoutMs: 5000 });
        await editor.capture("markdown");

        // Into the editor, past the popup.
        await hover(90, 5);
        await editor.waitForText((t) => !t.includes(MARKDOWN_TIP), { timeoutMs: 5000 });
        await editor.capture("closed");

        const lazy = await cellOf(editor, "lazy row");
        await hover(lazy.x, lazy.y);
        await editor.waitForText((t) => t.includes("Resolved tip"), { timeoutMs: 5000 });
        await editor.capture("resolved");

        await editor.click(lazy.x, lazy.y);
        await editor.waitForText((t) => t.includes("Hello from the lazy row"), { timeoutMs: 5000 });
        await editor.capture("resolved-command");
    },
});
