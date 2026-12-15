import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

/** B: eager, opens resources of other extensions' schemes. */
const OPENER = extensionFixture("diode.foreignOpener", "opensForeignScheme.cjs");

/**
 * An extension that activates only on `onFileSystem:<scheme>`. `body` runs in `activate(context)` with `vscode` in
 * scope. The provider of A registers after a pause, so a caller that doesn't wait would miss it.
 */
function onFileSystem(name: string, scheme: string, body: string): IExtensionRegistration {
    return {
        id: `test.${name}`,
        manifest: { name, publisher: "test", version: "0.0.1" },
        source: `exports.activate = async function activate(context) { const vscode = require("vscode"); ${body} };`,
        filename: `/diode/builtin/test.${name}/out/extension.cjs`,
        activationEvents: [`onFileSystem:${scheme}`],
    };
}

const MEMFS = onFileSystem(
    "memfs",
    "memfs",
    `
    globalThis.memfsActivations = (globalThis.memfsActivations || 0) + 1;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const text = new TextEncoder().encode("hello from A\\n");
    context.subscriptions.push(vscode.workspace.registerFileSystemProvider("memfs", {
        onDidChangeFile: new vscode.EventEmitter().event,
        watch: () => new vscode.Disposable(() => {}),
        stat: (uri) => {
            if (uri.path !== "/a.txt") throw vscode.FileSystemError.FileNotFound(uri);
            return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: text.length };
        },
        readDirectory: () => [],
        createDirectory: () => {},
        readFile: (uri) => {
            if (uri.path !== "/a.txt") throw vscode.FileSystemError.FileNotFound(uri);
            return text;
        },
        writeFile: () => {},
        delete: () => {},
        rename: () => {},
    }, { isReadonly: true }));
    `,
);
const NOTHING = onFileSystem("nothing", "nothing", "globalThis.nothingActivated = true;");
const BROKEN = onFileSystem("broken", "broken", 'throw new Error("broken on purpose");');
const CONTENT = onFileSystem(
    "content",
    "virt",
    `
    await new Promise((resolve) => setTimeout(resolve, 20));
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider("virt", {
        provideTextDocumentContent: () => "from a content provider\\n",
    }));
    `,
);

interface IReport {
    ok: boolean;
    value?: unknown;
    message?: string;
}

describe("ExtensionHost — opening a resource of a scheme activates onFileSystem:<scheme> and waits for it", () => {
    let harness: IExtensionHarness;
    const failures: string[] = [];

    beforeEach(async () => {
        harness = await createExtensionTestHarness({ extensions: [OPENER, MEMFS, NOTHING, BROKEN, CONTENT] });
        failures.length = 0;
        harness.group.onDidFailOpen(({ uri, reason }) => failures.push(`${uri.toString()}: ${reason}`));
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const run = <T>(id: string, ...args: unknown[]) => harness.commandRegistry.execute(id, ...args) as Promise<T>;
    const active = () => harness.group.getActiveEditor();

    it("vscode.open of a resource of a not yet active provider opens its tab", async () => {
        await expect(run("foreign.activations")).resolves.toBe(0);

        await expect(run<IReport>("foreign.open", "memfs:/a.txt")).resolves.toEqual({ ok: true, value: null });

        expect(failures).toEqual([]);
        expect(active()?.uri.toString()).toBe("memfs:/a.txt");
        expect(active()?.label).toBe("a.txt");
        expect(active()?.getText()).toBe("hello from A\n");
        await expect(run("foreign.activations")).resolves.toBe(1);
    });

    it("openTextDocument of such a resource returns its live text", async () => {
        await expect(run<IReport>("foreign.openDocument", "memfs:/a.txt")).resolves.toEqual({
            ok: true,
            value: "hello from A\n",
        });
        expect(harness.group.getFileModelsWithoutEditor().map((model) => model.uri.toString())).toEqual([
            "memfs:/a.txt",
        ]);
    });

    it("two opens before the activation ends wait for one activation, and both open", async () => {
        const [tab, document] = await Promise.all([
            run<IReport>("foreign.open", "memfs:/a.txt"),
            run<IReport>("foreign.openDocument", "memfs:/a.txt"),
        ]);

        expect(tab).toEqual({ ok: true, value: null });
        expect(document).toEqual({ ok: true, value: "hello from A\n" });
        expect(active()?.getText()).toBe("hello from A\n");
        await run("foreign.open", "memfs:/a.txt");
        await expect(run("foreign.activations")).resolves.toBe(1);
    });

    it("a content provider that the activation brings opens a synthetic tab", async () => {
        await run("foreign.open", "virt:/v.txt");

        expect(failures).toEqual([]);
        expect(active()?.getText()).toBe("from a content provider\n");
        await expect(run<IReport>("foreign.openDocument", "virt:/v.txt")).resolves.toEqual({
            ok: true,
            value: "from a content provider\n",
        });
    });

    it("an activation that registers no provider ends in the no-provider reason", async () => {
        await run("foreign.open", "nothing:/x.txt");

        expect(failures).toEqual(['nothing:/x.txt: no file system provider for scheme "nothing"']);
        expect(active()).toBeNull();
        await expect(run<IReport>("foreign.openDocument", "nothing:/x.txt")).resolves.toMatchObject({ ok: false });
    });

    it("a scheme nobody waits for fails the same way", async () => {
        await run("foreign.open", "nobody:/x.txt");

        expect(failures).toEqual(['nobody:/x.txt: no file system provider for scheme "nobody"']);
    });

    it("an activation that throws ends the wait: the reason, and the editor lives on", async () => {
        await run("foreign.open", "broken:/x.txt");
        expect(failures).toEqual(['broken:/x.txt: no file system provider for scheme "broken"']);

        await run("foreign.open", "memfs:/a.txt");
        expect(active()?.getText()).toBe("hello from A\n");
    });
});
