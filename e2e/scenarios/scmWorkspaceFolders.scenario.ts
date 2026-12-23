import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Editing `folders` is what Add/Remove Folder does. The first folder stays, so the extension host lives on and the
// git extension itself has to move to the next repository.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-scm-folders-demo-"));
const workspaceFile = join(sampleDir, "shop.code-workspace");

function git(cwd: string, ...args: string[]): void {
    execFileSync("git", args, { cwd, stdio: "ignore" });
}

function makeRepo(name: string): void {
    const dir = join(sampleDir, name);
    mkdirSync(dir);
    git(dir, "init", "-q", "-b", `${name}-main`);
    git(dir, "config", "user.email", "t@example.com");
    git(dir, "config", "user.name", "Test");
    git(dir, "config", "commit.gpgsign", "false");
    // The same relative path in every repository: only the shown one marks its file.
    writeFileSync(join(dir, "index.ts"), `export const name = "${name}";\nexport const version = 1;\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", `feat: ${name}`);
    writeFileSync(join(dir, "index.ts"), `export const name = "${name}";\nexport const version = 2;\n`);
}

function setFolders(...names: string[]): void {
    writeFileSync(workspaceFile, JSON.stringify({ folders: names.map((path) => ({ path })) }, null, 4));
}

/** The status letter at the right edge of the Explorer's row; one `index.ts` per folder, in the folders' order. */
function badges(text: string): string[] {
    return [...text.matchAll(/index\.ts( +M)?(?= |│|$)/gmu)].map((match) => (match[1] === undefined ? "-" : "M"));
}

export default defineScenario({
    name: "scm-workspace-folders",
    title: "Source Control shows the first workspace folder with a repository and moves on when it is removed",
    open: [workspaceFile],
    cols: 100,
    rows: 24,
    // Needs the extension host — the git extension looks for the repository.
    skipOn: ["win32", "darwin"],
    prepare() {
        mkdirSync(join(sampleDir, "notes"));
        writeFileSync(join(sampleDir, "notes", "todo.md"), "# To do\n");
        makeRepo("api");
        makeRepo("web");
        setFolders("notes", "api", "web");
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("api-main") && badges(t).join() === "M,-", { timeoutMs: 30_000 });
        await editor.capture("first-repository");

        setFolders("notes", "web");
        await editor.waitForText((t) => t.includes("web-main") && !t.includes("api-main") && badges(t).join() === "M", {
            timeoutMs: 30_000,
        });
        await editor.capture("next-repository");

        setFolders("notes");
        await editor.waitForText((t) => t.includes("todo.md") && !t.includes("web-main"), { timeoutMs: 30_000 });
        await editor.capture("no-repository");
    },
});
