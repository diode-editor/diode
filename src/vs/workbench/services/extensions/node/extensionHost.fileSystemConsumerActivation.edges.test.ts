import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { createExtensionTestHarness, type IExtensionHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

function extension(name: string, activationEvents: string[], body: string): IExtensionRegistration {
    return {
        id: `test.${name}`,
        manifest: { name, publisher: "test", version: "0.0.1" },
        source: `exports.activate = async function activate(context) { const vscode = require("vscode"); ${body} };`,
        filename: `/diode/builtin/test.${name}/out/extension.cjs`,
        activationEvents,
    };
}

function memfs(name: string, scheme: string, options: { readonly?: boolean } = {}): IExtensionRegistration {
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
        }, { isReadonly: ${options.readonly ? "true" : "false"} }));
        `,
    );
}

const CONSUMER = extension(
    "consumer",
    ["*"],
    `
    const decode = (bytes) => new TextDecoder().decode(bytes);
    const report = (promise) => promise.then(
        (value) => ({ ok: true, value: value instanceof Uint8Array ? decode(value) : value === undefined ? null : value }),
        (error) => ({ ok: false, code: error && error.code }),
    );
    context.subscriptions.push(
        vscode.commands.registerCommand("consumer.activations", (scheme) => (globalThis.activations || {})[scheme] || 0),
        vscode.commands.registerCommand("consumer.fs", (method, ...args) => {
            const uris = args.map((arg) => (typeof arg === "string" && arg.includes(":") ? vscode.Uri.parse(arg) : arg));
            return report(Promise.resolve().then(() => vscode.workspace.fs[method](...uris)));
        }),
        vscode.commands.registerCommand("consumer.write", (uri, text) =>
            report(vscode.workspace.fs.writeFile(vscode.Uri.parse(uri), new TextEncoder().encode(text))),
        ),
        vscode.commands.registerCommand("consumer.open", (uri) =>
            report(vscode.workspace.openTextDocument(vscode.Uri.parse(uri)).then((d) => d.getText())),
        ),
    );
    `,
);

const LATE = extension(
    "late",
    ["onFileSystem:late"],
    `setTimeout(() => {
        context.subscriptions.push(vscode.workspace.registerFileSystemProvider("late", {
            onDidChangeFile: new vscode.EventEmitter().event,
            watch: () => new vscode.Disposable(() => {}),
            stat: () => ({ type: vscode.FileType.File, ctime: 0, mtime: 0, size: 1 }),
            readDirectory: () => [], createDirectory: () => {},
            readFile: () => new TextEncoder().encode("late"),
            writeFile: () => {}, delete: () => {}, rename: () => {},
        }));
    }, 200);`,
);
const NOTHING = extension("nothing", ["onFileSystem:nothing"], "");
const BROKEN = extension("broken", ["onFileSystem:broken"], 'throw new Error("broken on purpose");');

describe("ExtensionHost — workspace.fs activation edges [api:workspace.fs]", () => {
    let harness: IExtensionHarness | undefined;
    afterEach(async () => {
        await harness?.dispose();
        harness = undefined;
    });
    const start = async () => {
        harness = await createExtensionTestHarness({
            extensions: [
                memfs("memfs", "memfs"),
                memfs("second", "second"),
                memfs("ro", "ro", { readonly: true }),
                LATE,
                NOTHING,
                BROKEN,
                CONSUMER,
            ],
        });
        return harness;
    };
    const run = <T>(id: string, ...args: unknown[]) => harness!.commandRegistry.execute(id, ...args) as Promise<T>;
    const call = (method: string, ...args: unknown[]) => run("consumer.fs", method, ...args);

    it("the first call on a scheme that is activating reports the provider's own error, not Unavailable", async () => {
        await start();
        await expect(call("readFile", "memfs:/missing.txt")).resolves.toEqual({ ok: false, code: "FileNotFound" });
    });

    it("the first write on a read-only scheme reports NoPermissions", async () => {
        await start();
        await expect(run("consumer.write", "ro:/x.txt", "x")).resolves.toEqual({ ok: false, code: "NoPermissions" });
    });

    it("isWritableFileSystem is undefined before the activation and reflects the provider after", async () => {
        await start();
        await expect(call("isWritableFileSystem", "ro")).resolves.toEqual({ ok: true, value: null });
        await expect(call("stat", "ro:/hello.txt")).resolves.toMatchObject({ ok: true });
        await expect(call("isWritableFileSystem", "ro")).resolves.toEqual({ ok: true, value: false });
    });

    it("repeated calls after a failed activation keep answering Unavailable", async () => {
        await start();
        for (let i = 0; i < 3; i++) {
            await expect(call("readFile", "broken:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });
            await expect(call("stat", "nothing:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });
        }
    });

    it("copy from file: to a scheme without a provider yet activates it and copies", async () => {
        const h = await start();
        const source = h.writeFile("src.txt", "from disk");
        await expect(call("copy", pathToFileURL(source).href, "second:/copied.txt")).resolves.toEqual({
            ok: true,
            value: null,
        });
        await expect(call("readFile", "second:/copied.txt")).resolves.toEqual({ ok: true, value: "from disk" });
    });

    it("two schemes activated at once both answer", async () => {
        await start();
        const [a, b] = await Promise.all([call("readFile", "memfs:/hello.txt"), call("readFile", "second:/hello.txt")]);
        expect(a).toEqual({ ok: true, value: "hello from memfs" });
        expect(b).toEqual({ ok: true, value: "hello from second" });
    });

    it("openTextDocument and workspace.fs at once share one activation", async () => {
        await start();
        const [doc, read] = await Promise.all([
            run("consumer.open", "memfs:/hello.txt"),
            call("readFile", "memfs:/hello.txt"),
        ]);
        expect(doc).toEqual({ ok: true, value: "hello from memfs" });
        expect(read).toEqual({ ok: true, value: "hello from memfs" });
        await expect(run("consumer.activations", "memfs")).resolves.toBe(1);
    });

    it("a provider registered after its activation settled: Unavailable (as VS Code), then works on a later call", async () => {
        await start();
        await expect(call("readFile", "late:/x")).resolves.toEqual({ ok: false, code: "Unavailable" });
        await new Promise((r) => setTimeout(r, 400));
        await expect(call("readFile", "late:/x")).resolves.toEqual({ ok: true, value: "late" });
    });

    it("after the extension host restarts, workspace.fs activates the scheme again", async () => {
        const h = await start();
        await expect(call("readFile", "memfs:/hello.txt")).resolves.toEqual({ ok: true, value: "hello from memfs" });
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), "diode-1441-"));
        await h.openFolder(folder);
        await expect(call("readFile", "memfs:/hello.txt")).resolves.toEqual({ ok: true, value: "hello from memfs" });
        await expect(run("consumer.activations", "memfs")).resolves.toBe(1);
    });
});
