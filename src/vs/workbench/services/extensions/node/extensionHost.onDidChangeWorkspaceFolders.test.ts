import * as fs from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { WorkspaceFoldersExtensionAdapter } from "../../../api/browser/workspaceFoldersExtensionAdapter.ts";

const ID = "test.rootFolderJournal";

/**
 * As upstream, the event fires only for in-place changes of an open `.code-workspace` that keep the first folder;
 * another first folder, another workspace and any change of a folder window restart the extension host.
 */
async function setup() {
    // The sink is created before the harness it opens folders in.
    const late: { harness?: IExtensionHarness } = {};
    const sink = new WorkspaceFoldersExtensionAdapter(
        (folder) => void late.harness?.openFolder(folder),
        { show: () => ({ dispose: () => undefined }) as never },
        () => undefined,
    );
    const harness = await createExtensionTestHarness({
        extensions: [extensionFixture(ID, "rootFolderJournal.cjs")],
        workspaceFoldersSink: sink,
    });
    late.harness = harness;
    const other = path.join(harness.tmpDir, "other");
    fs.mkdirSync(other);
    const journalPath = path.join(harness.tmpDir, "globalStorage", ID.toLowerCase(), "journal.txt");
    const journal = (): string[] =>
        fs.existsSync(journalPath) ? fs.readFileSync(journalPath, "utf-8").trim().split("\n") : [];
    return { harness, other, journal };
}

/** The price of a subprocess restart under load; the tests get room for it on top of the default 5 s. */
const RESTART_TIMEOUT_MS = 15_000;

/**
 * The journal has one line per fact, `<what> <pid> <payload>`: the old process activated in `from`, never saw an
 * event, and a different process activated in `to`.
 */
async function expectRestartedWithoutEvent(journal: () => string[], from: string, to: string): Promise<void> {
    // A restart is a new subprocess: its spawn and activation, not one RPC round trip. Under a full local load
    // (check:diff, Stryker's initial run) that took longer than the default 1 s of `expect.poll`.
    await expect.poll(journal, { timeout: RESTART_TIMEOUT_MS }).toHaveLength(4);
    const lines = journal().map((line) => line.split(" "));
    expect(lines.map((words) => words.toSpliced(1, 1).join(" "))).toEqual([
        `activate ${from}`,
        "disposable true",
        `activate ${to}`,
        "disposable true",
    ]);
    expect(lines[2]?.[1]).not.toBe(lines[0]?.[1]);
}

describe("ExtensionHost — workspace.onDidChangeWorkspaceFolders", { timeout: 2 * RESTART_TIMEOUT_MS }, () => {
    it("[api:workspace.onDidChangeWorkspaceFolders] Open Folder: no event in the old subprocess, the restarted extension sees the new folder in activate()", async () => {
        const { harness, other, journal } = await setup();
        try {
            await expect.poll(journal).toHaveLength(2);
            await harness.openFolder(other);

            await expectRestartedWithoutEvent(journal, harness.tmpDir, other);
        } finally {
            await harness.dispose();
        }
    });

    it("[api:workspace.onDidChangeWorkspaceFolders] [api:WorkspaceFoldersChangeEvent.added] [api:WorkspaceFoldersChangeEvent.removed] folders after the first one change: the same subprocess gets the event and already sees the new workspaceFolders", async () => {
        const { harness, journal } = await setup();
        const file = path.join(harness.tmpDir, "w.code-workspace");
        const folder = (name: string) => ({ path: path.join(harness.tmpDir, name), name });
        try {
            await harness.setWorkspaceFile(file, [folder("a"), folder("b")]);
            await expect.poll(journal, { timeout: RESTART_TIMEOUT_MS }).toHaveLength(4);
            const pid = journal()[2]?.split(" ")[1];

            await harness.setWorkspaceFile(file, [folder("a"), folder("b"), folder("c")]);
            await harness.setWorkspaceFile(file, [folder("a"), folder("c")]);
            await harness.setWorkspaceFile(file, [folder("a"), { ...folder("c"), name: "web" }]);

            await expect.poll(journal).toHaveLength(7);
            expect(journal().slice(4)).toEqual([
                `event ${pid} +c - =0:a,1:b,2:c`,
                `event ${pid} + -b =0:a,1:c`,
                `event ${pid} + - =0:a,1:web`,
            ]);
        } finally {
            await harness.dispose();
        }
    });

    it("[api:workspace.onDidChangeWorkspaceFolders] another first folder: a restart, no event in the old subprocess", async () => {
        const { harness, journal } = await setup();
        const file = path.join(harness.tmpDir, "w.code-workspace");
        const a = path.join(harness.tmpDir, "a");
        const b = path.join(harness.tmpDir, "b");
        try {
            await harness.setWorkspaceFile(file, [
                { path: a, name: "a" },
                { path: b, name: "b" },
            ]);
            await expect.poll(journal, { timeout: RESTART_TIMEOUT_MS }).toHaveLength(4);
            await harness.setWorkspaceFile(file, [{ path: b, name: "b" }]);

            await expect.poll(journal, { timeout: RESTART_TIMEOUT_MS }).toHaveLength(6);
            const lines = journal().slice(2);
            expect(lines.filter((line) => line.startsWith("event"))).toEqual([]);
            const [before, , after] = lines.map((line) => line.split(" "));
            expect([before[2], after[2]]).toEqual([`${a},${b}`, b]);
            expect(after[1]).not.toBe(before[1]);
        } finally {
            await harness.dispose();
        }
    });

    it("workspaceContains: of an added folder activates an extension that sees it", async () => {
        const harness = await createExtensionTestHarness({
            activateEvents: [],
            extensions: [
                { ...extensionFixture(ID, "rootFolderJournal.cjs"), activationEvents: ["workspaceContains:pom.xml"] },
            ],
        });
        const file = path.join(harness.tmpDir, "w.code-workspace");
        const a = { path: path.join(harness.tmpDir, "a"), name: "a" };
        const java = { path: path.join(harness.tmpDir, "java"), name: "java" };
        harness.writeFile("java/pom.xml", "<project/>");
        try {
            await harness.setWorkspaceFile(file, [a]);
            expect(harness.host.hasExtension(ID)).toBe(false);
            await harness.setWorkspaceFile(file, [a, java]);
            expect(harness.host.hasExtension(ID)).toBe(true);
            const journal = fs.readFileSync(
                path.join(harness.tmpDir, "globalStorage", ID.toLowerCase(), "journal.txt"),
                "utf-8",
            );
            expect(journal.split("\n")[0]?.split(" ")[2]).toBe(`${a.path},${java.path}`);
        } finally {
            await harness.dispose();
        }
    });

    it("[api:workspace.onDidChangeWorkspaceFolders] updateWorkspaceFolders onto one folder: true, no event, the restarted extension sees the new folder", async () => {
        const { harness, other, journal } = await setup();
        try {
            await expect(harness.commandRegistry.execute("test.replaceFolder", other)).resolves.toBe(true);

            await expectRestartedWithoutEvent(journal, harness.tmpDir, other);
        } finally {
            await harness.dispose();
        }
    });
});
