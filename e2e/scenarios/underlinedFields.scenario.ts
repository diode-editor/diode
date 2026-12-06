import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Changes are made ON DISK: the list comes from `git status`, which sees only saved content.

function git(cwd: string, ...args: string[]): void {
    execFileSync("git", args, { cwd, stdio: "ignore" });
}

function makeRepo(): string {
    const repoDir = mkdtempSync(join(tmpdir(), "diode-fields-demo-"));
    git(repoDir, "init", "-q");
    git(repoDir, "config", "user.email", "t@example.com");
    git(repoDir, "config", "user.name", "Test");
    git(repoDir, "config", "commit.gpgsign", "false");
    writeFileSync(join(repoDir, "a.ts"), "export const a = 1;\n");
    git(repoDir, "add", "-A");
    git(repoDir, "commit", "-qm", "init");
    writeFileSync(join(repoDir, "a.ts"), "export const a = 2;\n");
    // Long enough to be cut: the status letter keeps its gap.
    writeFileSync(join(repoDir, "aVeryLongFileNameThatDoesNotFit.ts"), "export const b = 1;\n");
    return repoDir;
}

const repoDir = makeRepo();
const registry = resolve(repoRoot, "e2e", "fixtures", "registry");

export default defineScenario({
    name: "underlined-fields",
    title: "Commit message and Extensions search look like Search; status letters keep their gaps",
    open: [repoDir],
    extraArgs: [`--registry=${registry}`],
    cols: 90,
    rows: 24,
    // Needs the extension host — the git extension publishes the change set.
    skipOn: ["win32", "darwin"],
    // The headless DSL cannot encode the real view shortcuts; the letters avoid menu bar mnemonics.
    userKeybindings: [
        { key: "alt+c", command: "workbench.view.scm" },
        { key: "f6", command: "workbench.view.extensions" },
        { key: "alt+q", command: "workbench.view.search" },
    ],
    async run(editor) {
        await editor.waitForText((t) => t.includes("a.ts"));

        await editor.sendKey("Alt+C");
        await editor.waitForText((t) => t.includes("Message") && t.includes("aVeryLong"));
        await editor.capture("source-control");

        // The cursor row paints the gaps around the letter as well.
        await editor.clickNode("#changesList");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.capture("source-control-cursor");

        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes("Search Extensions") && t.includes("Acme Sample"));
        await editor.capture("extensions");

        await editor.sendKey("Alt+Q");
        await editor.waitForText((t) => t.includes("files to include") || t.includes("SEARCH"));
        await editor.capture("search");
    },
});
