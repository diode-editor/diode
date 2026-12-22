import { resolve } from "node:path";

import { explorerTitle } from "../helpers/explorerTitle.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// `web.code-workspace` hides `backend`, `backend.code-workspace` hides `web`; the directory's `.diode/settings.json`
// hides `generated` and applies on top of the workspace file (folder layer, as upstream). As upstream, a window from a
// workspace file shows its folder as a row of its own (`workspaceFile`, the folder's name), the entries under it —
// one level deeper, so the default sidebar clips `backend.code-workspace`.

const fixture = resolve(repoRoot, "e2e", "fixtures", "workspaceFile");

/**
 * A chevron (one character in the frame text) and the name, nothing after up to the sidebar frame's right line;
 * files don't match the pattern. The row starts with the sidebar frame's left line, then the indent (spaces
 * and indent guides).
 */
function hasDir(screen: string, name: string): boolean {
    return new RegExp(`^│[\\s│]*\\S?\\s*${name}\\s*│`, "m").test(screen);
}

export default defineScenario({
    name: "workspace-file",
    title: "Workspace file: two .code-workspace files over one folder — two sets of settings",
    open: [resolve(fixture, "web.code-workspace")],
    cols: 110,
    rows: 26,
    async run(editor) {
        await editor.waitForText(
            (t) =>
                t.includes(explorerTitle(resolve(fixture, "web.code-workspace"))) &&
                t.includes("web.code-workspace") &&
                hasDir(t, "workspaceFile") &&
                hasDir(t, "web") &&
                !hasDir(t, "backend") &&
                !hasDir(t, "generated"),
        );
        await editor.capture("web");

        await editor.sendKey("F1");
        await editor.sendText("Open Workspace from File");
        await editor.waitForText((t) => t.includes("File: Open Workspace from File..."));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Enter a .code-workspace file path"));
        await editor.sendText(resolve(fixture, "backend.code-workspace"));
        await editor.sendKey("Enter");

        await editor.waitForText((t) => hasDir(t, "workspaceFile") && hasDir(t, "backend") && !hasDir(t, "web") && !hasDir(t, "generated"));
        await editor.capture("backend");
    },
});
