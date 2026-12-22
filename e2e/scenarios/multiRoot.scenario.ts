import { resolve } from "node:path";

import { explorerTitle } from "../helpers/explorerTitle.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// `multiRoot.code-workspace` names two folders, `a` and `b` (shown as `backend`); `noFolders.code-workspace` none.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRoot");

export default defineScenario({
    name: "multi-root",
    title: "Multi-root: a .code-workspace with two folders, then one without folders",
    open: [resolve(fixture, "multiRoot.code-workspace")],
    cols: 110,
    rows: 26,
    async run(editor) {
        await editor.waitForText(
            (t) =>
                t.includes(explorerTitle(resolve(fixture, "multiRoot.code-workspace"))) &&
                /app\.ts[^]*backend[^]*server\.py/u.test(t),
        );
        await editor.capture("two-folders");

        await editor.sendKey("F1");
        await editor.sendText("Open Workspace from File");
        await editor.waitForText((t) => t.includes("File: Open Workspace from File..."));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Enter a .code-workspace file path"));
        await editor.sendText(resolve(fixture, "noFolders.code-workspace"));
        await editor.sendKey("Enter");

        // The sidebar wraps the sentence.
        await editor.waitForText((t) => t.includes("You have not yet added a") && !t.includes("server.py"));
        await editor.capture("no-folders");
    },
});
