import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    type IExtensionHarness,
    manifestWithDefaults,
    registerAndActivate,
} from "../../src/TestUtils/ExtensionTestHarness.ts";
import { Uri } from "../../src/vs/base/common/uri.ts";
import { PUBLISH_CHANGES_COMMAND } from "../../src/vs/workbench/contrib/scm/browser/changesService.ts";
import { ORIGINAL_RESOURCE_COMMAND } from "../../src/vs/workbench/contrib/scm/browser/commandOriginalResourceProvider.ts";
import { PUBLISH_LOG_COMMAND } from "../../src/vs/workbench/contrib/scm/browser/graphService.ts";
import { PUBLISH_REPO_STATE_COMMAND } from "../../src/vs/workbench/contrib/scm/browser/repoStateService.ts";
import { GIT_OP_COMMAND } from "../../src/vs/workbench/contrib/scm/common/gitProtocol.ts";
import { DecorationsService } from "../../src/vs/workbench/services/decorations/common/decorationsService.ts";

const GIT_MAIN = fileURLToPath(new URL("./main.ts", import.meta.url));

function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

/** What the core holds: the last thing of every channel. */
interface ICoreView {
    changes: { uri: string }[] | null | undefined;
    log: { commits: { subject: string }[] } | null | undefined;
    state: { root: string; branch: string } | null | undefined;
    /** Of the repositories as they came, `null` for none; repeats dropped, as the core does. */
    branches: (string | null)[];
}

describe("builtin git plugin — the repository of a multi-folder window", { timeout: 30_000 }, () => {
    let dir: string;
    let harness: IExtensionHarness;
    let core: ICoreView;
    let decorations: DecorationsService;
    let commandWithProvider: [added: boolean, command: boolean][];

    beforeEach(() => {
        commandWithProvider = [];
        // Real paths: git answers with them, and the temp directory is a link on macOS.
        dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "diode-git-folders-")));
        for (const name of ["plain", "bare", "a", "b"]) fs.mkdirSync(path.join(dir, name));
        // The same relative path is changed in both.
        for (const name of ["a", "b"]) {
            const repo = path.join(dir, name);
            git(repo, "init", "-q", "-b", `branch-${name}`);
            git(repo, "config", "user.email", "t@example.com");
            git(repo, "config", "user.name", "Test");
            git(repo, "config", "commit.gpgsign", "false");
            fs.mkdirSync(path.join(repo, "one"));
            fs.mkdirSync(path.join(repo, "two"));
            fs.writeFileSync(path.join(repo, "same.txt"), `${name}\n`);
            git(repo, "add", "-A");
            git(repo, "commit", "-qm", `init ${name}`);
            fs.writeFileSync(path.join(repo, "same.txt"), `${name} changed\n`);
        }
    });

    afterEach(async () => {
        await harness.dispose();
        decorations.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const setFolders = (names: readonly string[]): Promise<void> =>
        harness.setWorkspaceFile(
            path.join(dir, "test.code-workspace"),
            names.map((name) => ({ path: path.join(dir, name), name })),
        );

    async function open(...names: string[]): Promise<void> {
        decorations = new DecorationsService();
        harness = await createExtensionTestHarness({
            workspaceFolders: [path.join(dir, names[0])],
            fileDecorations: decorations,
        });
        core = { changes: undefined, log: undefined, state: undefined, branches: [] };
        harness.commandRegistry.register(PUBLISH_CHANGES_COMMAND, (payload) => {
            core.changes = payload as ICoreView["changes"];
        });
        harness.commandRegistry.register(PUBLISH_LOG_COMMAND, (payload) => {
            core.log = payload as ICoreView["log"];
        });
        harness.commandRegistry.register(PUBLISH_REPO_STATE_COMMAND, (payload) => {
            core.state = payload as ICoreView["state"];
            const branch = core.state?.branch ?? null;
            if (core.branches.at(-1) !== branch) core.branches.push(branch);
        });
        harness.fileService.onDidChangeFileSystemProviderRegistrations(({ scheme, added }) => {
            // The core recomputes the bars right then: the command must be there to ask, or not be there at all.
            if (scheme === "git")
                commandWithProvider.push([added, harness.commandRegistry.has(ORIGINAL_RESOURCE_COMMAND)]);
        });
        await setFolders(names);
        await registerAndActivate(harness.host, {
            id: "diode.git",
            manifest: manifestWithDefaults(
                { name: "git", publisher: "diode", version: "0.1.0" },
                { "git.enabled": true, "git.decorations.enabled": true, "git.refreshDebounce": 0 },
            ),
            mainPath: GIT_MAIN,
        });
    }

    const until = (assertion: () => void | Promise<void>): Promise<void> =>
        vi.waitFor(assertion, { timeout: 10_000, interval: 25 });

    const fileOf = (name: string): Uri => Uri.file(path.join(dir, name, "same.txt"));

    const originalOf = (name: string): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(ORIGINAL_RESOURCE_COMMAND, fileOf(name).toString()));

    /** Source Control, the Explorer and the gutter are all about this repository and nothing else. */
    async function expectRepository(name: string, other: string): Promise<void> {
        await until(() => {
            expect(core.state).toMatchObject({ root: path.join(dir, name), branch: `branch-${name}` });
            expect(core.changes?.map(({ uri }) => uri)).toEqual([fileOf(name).toString()]);
            expect(core.log?.commits.map(({ subject }) => subject)).toEqual([`init ${name}`]);
            expect(decorations.getDecoration(fileOf(name), false)?.badge).toBe("M");
        });
        expect(decorations.getDecoration(fileOf(other), false)).toBeUndefined();
        expect(await originalOf(name)).toMatch(/^git:/);
        expect(await originalOf(other)).toBeNull();
    }

    async function expectNoRepository(): Promise<void> {
        await until(() => {
            expect(core).toMatchObject({ state: null, changes: null, log: null });
            for (const name of ["a", "b"]) expect(decorations.getDecoration(fileOf(name), false)).toBeUndefined();
        });
        expect(harness.commandRegistry.has(ORIGINAL_RESOURCE_COMMAND)).toBe(false);
        expect(harness.commandRegistry.has(GIT_OP_COMMAND)).toBe(false);
    }

    it.each([
        { folders: ["plain", "a"], name: "a", other: "b" },
        { folders: ["a", "plain"], name: "a", other: "b" },
        { folders: ["a", "b"], name: "a", other: "b" },
        { folders: ["b", "a"], name: "b", other: "a" },
        { folders: ["plain", "missing", "b"], name: "b", other: "a" },
    ])("$folders: the first folder with a repository gives it", async ({ folders, name, other }) => {
        await open(...folders);
        await expectRepository(name, other);
    });

    it("no folder has a repository: nothing", async () => {
        await open("plain", "bare");
        await expectNoRepository();
    });

    it("an added folder brings the repository only when there is none; a removed one gives way to the next", async () => {
        await open("plain");
        await expectNoRepository();

        await setFolders(["plain", "a"]);
        await expectRepository("a", "b");

        await setFolders(["plain", "b", "a"]);
        // The round trip after it: the extension has seen both sets by now.
        await setFolders(["plain", "b", "a", "bare"]);
        await harness.commandRegistry.execute(GIT_OP_COMMAND, { op: "refresh" });
        expect(core.branches).toEqual([null, "branch-a"]);
        await expectRepository("a", "b");

        await setFolders(["plain", "b"]);
        await expectRepository("b", "a");
        expect(core.branches).toEqual([null, "branch-a", null, "branch-b"]);

        await setFolders(["plain"]);
        await expectNoRepository();
        expect(commandWithProvider).toEqual([
            [true, true],
            [false, false],
            [true, true],
            [false, false],
        ]);
    });

    it("two folders of one repository are one: it outlives the first of them", async () => {
        await open("plain", "a/one", "a/two");
        await expectRepository("a", "b");

        await setFolders(["plain", "b", "a/two"]);
        await expectRepository("b", "a");

        await setFolders(["plain", "a/one", "a/two", "b"]);
        await setFolders(["plain", "a/one", "a/two"]);
        await expectRepository("a", "b");
        const before = core.branches.length;
        await setFolders(["plain", "a/two"]);
        await setFolders(["plain", "a/two", "b"]);
        await harness.commandRegistry.execute(GIT_OP_COMMAND, { op: "refresh" });
        expect(core.branches).toHaveLength(before);
        await expectRepository("a", "b");
    });

    it("an operation belongs to the repository it was started in", async () => {
        await open("plain", "a", "b");
        await expectRepository("a", "b");
        const started = path.join(dir, "started");
        const release = path.join(dir, "release");
        const hook = path.join(dir, "a", ".git", "hooks", "pre-commit");
        fs.mkdirSync(path.dirname(hook), { recursive: true });
        fs.writeFileSync(hook, `#!/bin/sh\ntouch "${started}"\nwhile [ ! -e "${release}" ]; do sleep 0.05; done\n`, {
            mode: 0o755,
        });
        const root = path.join(dir, "a");
        const commit = harness.commandRegistry.execute(GIT_OP_COMMAND, {
            op: "commit",
            params: { message: "late", all: true },
            root,
        });
        const queued = harness.commandRegistry.execute(GIT_OP_COMMAND, {
            op: "branchCreate",
            params: { name: "queued" },
            root,
        });
        await until(() => {
            expect(fs.existsSync(started)).toBe(true);
        });

        await setFolders(["plain", "b"]);
        await expectRepository("b", "a");
        fs.writeFileSync(release, "");

        expect(await commit).toEqual({ ok: true });
        expect(git(root, "log", "-1", "--format=%s").trim()).toBe("late");
        expect(await queued).toMatchObject({ ok: false, kind: "unavailable" });
        const late = await harness.commandRegistry.execute(GIT_OP_COMMAND, {
            op: "branchCreate",
            params: { name: "picked-in-a" },
            root,
        });
        expect(late).toMatchObject({ ok: false, kind: "unavailable" });
        for (const name of ["a", "b"]) {
            expect(git(path.join(dir, name), "branch", "--format=%(refname:short)").trim()).toBe(`branch-${name}`);
        }
        await expectRepository("b", "a");
        expect(core.branches).toEqual(["branch-a", null, "branch-b"]);
    });
});
