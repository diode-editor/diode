import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createExtensionTestHarness, type IExtensionHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

/** `body` runs in `activate(context)` with `vscode` in scope. */
function extension(name: string, activationEvents: string[], body: string): IExtensionRegistration {
    return {
        id: `test.${name}`,
        manifest: { name, publisher: "test", version: "0.0.1" },
        source: `exports.activate = async function activate(context) { const vscode = require("vscode"); ${body} };`,
        filename: `/diode/builtin/test.${name}/out/extension.cjs`,
        activationEvents,
    };
}

/** A provider of `scheme` over a map; it registers after a pause, so a caller that doesn't wait would miss it. */
function memfs(name: string, scheme: string): IExtensionRegistration {
    return extension(
        name,
        [`onFileSystem:${scheme}`],
        `
        globalThis.activations = globalThis.activations || {};
        globalThis.activations["${scheme}"] = (globalThis.activations["${scheme}"] || 0) + 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
        const files = new Map([["/hello.txt", new TextEncoder().encode("hello from ${scheme}")]]);
        const stat = (uri) => {
            if (uri.path === "/") return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
            const data = files.get(uri.path);
            if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
            return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: data.length };
        };
        context.subscriptions.push(vscode.workspace.registerFileSystemProvider("${scheme}", {
            onDidChangeFile: new vscode.EventEmitter().event,
            watch: () => new vscode.Disposable(() => {}),
            stat,
            readDirectory: () => [...files.keys()].map((path) => [path.slice(1), vscode.FileType.File]),
            createDirectory: () => {},
            readFile: (uri) => { stat(uri); return files.get(uri.path); },
            writeFile: (uri, content) => { files.set(uri.path, content); },
            delete: (uri) => { stat(uri); files.delete(uri.path); },
            rename: (from, to) => { files.set(to.path, files.get(from.path)); files.delete(from.path); },
        }));
        `,
    );
}

/**
 * B, eager: reads `memfs:/hello.txt` in its own `activate`, as the issue's manual check does, and runs any
 * `workspace.fs` method on demand, reporting the value or the error's `code`.
 */
const CONSUMER = extension(
    "consumer",
    ["*"],
    `
    const decode = (bytes) => new TextDecoder().decode(bytes);
    const report = (promise) => promise.then(
        (value) => ({ ok: true, value: value instanceof Uint8Array ? decode(value) : value === undefined ? null : value }),
        (error) => ({ ok: false, code: error && error.code }),
    );
    globalThis.atActivation = await report(vscode.workspace.fs.readFile(vscode.Uri.parse("memfs:/hello.txt")));
    context.subscriptions.push(
        vscode.commands.registerCommand("consumer.atActivation", () => globalThis.atActivation),
        vscode.commands.registerCommand("consumer.activations", (scheme) => (globalThis.activations || {})[scheme] || 0),
        vscode.commands.registerCommand("consumer.write", (uri, text) =>
            report(vscode.workspace.fs.writeFile(vscode.Uri.parse(uri), new TextEncoder().encode(text))),
        ),
        vscode.commands.registerCommand("consumer.fs", (method, ...args) => {
            const uris = args.map((arg) => (typeof arg === "string" && arg.includes(":") ? vscode.Uri.parse(arg) : arg));
            return report(Promise.resolve().then(() => vscode.workspace.fs[method](...uris)));
        }),
    );
    `,
);

const SECOND = memfs("second", "second");
const NOTHING = extension("nothing", ["onFileSystem:nothing"], "");
const BROKEN = extension("broken", ["onFileSystem:broken"], 'throw new Error("broken on purpose");');

describe("ExtensionHost — workspace.fs on a scheme without a provider activates onFileSystem:<scheme> [api:workspace.fs]", () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            extensions: [memfs("memfs", "memfs"), SECOND, NOTHING, BROKEN, CONSUMER],
        });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const run = <T>(id: string, ...args: unknown[]) => harness.commandRegistry.execute(id, ...args) as Promise<T>;
    const fs = (method: string, ...args: unknown[]) => run("consumer.fs", method, ...args);

    it("the first readFile from another extension's activate returns the content, and the provider's extension is active", async () => {
        await expect(run("consumer.atActivation")).resolves.toEqual({ ok: true, value: "hello from memfs" });
        await expect(run("consumer.activations", "memfs")).resolves.toBe(1);
    });

    it("every method reaches the provider its activation brings", async () => {
        await expect(fs("stat", "second:/hello.txt")).resolves.toMatchObject({ ok: true, value: { type: 1 } });
        await expect(run("consumer.activations", "second")).resolves.toBe(1);
        await expect(fs("readDirectory", "second:/")).resolves.toEqual({ ok: true, value: [["hello.txt", 1]] });
        await expect(run("consumer.write", "second:/new.txt", "hi")).resolves.toEqual({
            ok: true,
            value: null,
        });
        await expect(fs("readFile", "second:/new.txt")).resolves.toEqual({ ok: true, value: "hi" });
        await expect(fs("isWritableFileSystem", "second")).resolves.toEqual({ ok: true, value: true });
    });

    it("rename across schemes activates both and moves the file", async () => {
        await expect(fs("rename", "memfs:/hello.txt", "second:/moved.txt")).resolves.toEqual({ ok: true, value: null });

        await expect(fs("readFile", "second:/moved.txt")).resolves.toEqual({ ok: true, value: "hello from memfs" });
        await expect(fs("stat", "memfs:/hello.txt")).resolves.toEqual({ ok: false, code: "FileNotFound" });
        await expect(run("consumer.activations", "second")).resolves.toBe(1);
    });

    it("calls during one activation wait for that same one", async () => {
        const results = await Promise.all([
            fs("readFile", "second:/hello.txt"),
            fs("stat", "second:/hello.txt"),
            fs("copy", "second:/hello.txt", "second:/copy.txt"),
        ]);

        expect(results.map((r) => (r as { ok: boolean }).ok)).toEqual([true, true, true]);
        await expect(run("consumer.activations", "second")).resolves.toBe(1);
    });

    it("an activation that registers nothing, one that throws, and a scheme nobody waits for: Unavailable", async () => {
        await expect(fs("readFile", "nothing:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });
        await expect(fs("delete", "broken:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });
        await expect(fs("createDirectory", "nobody:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });

        // The editor lives on: a working scheme still answers.
        await expect(fs("readFile", "second:/hello.txt")).resolves.toEqual({ ok: true, value: "hello from second" });
    });

    it("isWritableFileSystem is synchronous: a scheme not yet activated is unknown, as upstream", async () => {
        await expect(fs("isWritableFileSystem", "second")).resolves.toEqual({ ok: true, value: null });
        await expect(run("consumer.activations", "second")).resolves.toBe(0);
    });
});
