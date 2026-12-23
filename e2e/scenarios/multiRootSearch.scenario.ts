import { resolve } from "node:path";

import { explorerTitle } from "../helpers/explorerTitle.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// Folders `web` and `api` (shown as `backend`), each with its own README.md: one match in the first, two in the second.
const workspaceFile = resolve(repoRoot, "e2e", "fixtures", "multiRootSearch", "search.code-workspace");

export default defineScenario({
    name: "multi-root-search",
    title: "Multi-root: search in every folder, results under their folders, `./name` in files to include",
    open: [workspaceFile],
    cols: 110,
    rows: 24,
    // The e2e key-DSL can't encode Ctrl+Shift+F and Ctrl+Shift+J.
    userKeybindings: [
        { key: "f6", command: "workbench.view.search" },
        { key: "f9", command: "workbench.action.search.toggleQueryDetails" },
    ],
    async run(editor) {
        await editor.waitForText((t) => t.includes(explorerTitle(workspaceFile)));

        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes(" Aa  ab  .* "));
        await editor.sendText("needle");
        await editor.waitForText(
            (t) =>
                t.includes("3 results in 2 files") &&
                /web {2}1[^]*README\.md {2}1[^]*backend {2}2[^]*README\.md {2}2/u.test(t),
        );
        await editor.capture("both-folders");

        await editor.sendKey("F9");
        await editor.waitForText((t) => t.includes("files to include"));
        await editor.sendText("./backend");
        await editor.waitForText((t) => t.includes("2 results in 1 file") && !/web {2}1/u.test(t));
        await editor.capture("one-folder");

        await editor.sendText("s");
        await editor.waitForText((t) => t.includes("Workspace folder does not"));
        await editor.capture("unknown-folder");
    },
});
