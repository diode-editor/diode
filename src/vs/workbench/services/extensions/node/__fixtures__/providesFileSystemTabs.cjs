"use strict";

/**
 * Fixture for extensionHost.fileSystemTab.test.ts (#1407): resources of an extension's file system provider open as
 * tabs and live documents. Flat in-memory providers after `MemFS` of vscode-extension-samples `fsprovider-sample`:
 * - `memfs:` writable, fires `Changed` on its own writes as the sample does;
 * - `rofs:` read-only (`isReadonly: true`);
 * - `both:` a file system provider and a `TextDocumentContentProvider` of the same scheme, with different texts.
 * `memfs.seed` lays out the files, `memfs.touch`/`memfs.remove` change them behind the editor's back and fire
 * `onDidChangeFile`; the `fsTab.*` commands drive the API an extension would and report what it saw.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const encode = function (text) {
        return new TextEncoder().encode(text);
    };

    function memoryProvider(files, emitter) {
        return {
            onDidChangeFile: emitter.event,
            watch: function () {
                return new vscode.Disposable(function () {});
            },
            stat: function (uri) {
                const data = files.get(uri.path);
                if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
                return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: data.length };
            },
            readDirectory: function () {
                return [];
            },
            createDirectory: function () {},
            readFile: function (uri) {
                if (uri.path === "/denied.txt") throw vscode.FileSystemError.NoPermissions("access to /denied.txt is denied");
                if (uri.path === "/folder") throw vscode.FileSystemError.FileIsADirectory(uri);
                if (uri.path === "/unavailable.txt") throw vscode.FileSystemError.Unavailable(uri);
                const data = files.get(uri.path);
                if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
                return data;
            },
            writeFile: function (uri, content) {
                if (uri.path === "/refuse.txt") throw vscode.FileSystemError.NoPermissions("the provider refuses the write");
                files.set(uri.path, content);
                emitter.fire([{ type: vscode.FileChangeType.Changed, uri: uri }]);
            },
            delete: function (uri) {
                files.delete(uri.path);
            },
            rename: function () {},
        };
    }

    const memfs = new Map();
    const memfsChanges = new vscode.EventEmitter();
    const rofs = new Map([["/readme.md", encode("# Read me\n")]]);
    const both = new Map([["/x.txt", encode("from the file system\n")]]);

    const at = function (path) {
        return vscode.Uri.parse("memfs:" + path);
    };

    const saveEvents = [];
    const openedDocuments = [];
    /** A document the extension keeps a reference to across its close. */
    let kept;
    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider("memfs", memoryProvider(memfs, memfsChanges), {
            isCaseSensitive: true,
        }),
        vscode.workspace.registerFileSystemProvider("rofs", memoryProvider(rofs, new vscode.EventEmitter()), {
            isReadonly: true,
        }),
        vscode.workspace.registerFileSystemProvider("both", memoryProvider(both, new vscode.EventEmitter()), {
            isReadonly: true,
        }),
        vscode.workspace.registerTextDocumentContentProvider("both", {
            provideTextDocumentContent: function () {
                return "from the content provider\n";
            },
        }),
        vscode.workspace.onWillSaveTextDocument(function (event) {
            saveEvents.push("will " + event.document.uri.toString());
        }),
        vscode.workspace.onDidSaveTextDocument(function (document) {
            saveEvents.push("did " + document.uri.toString());
        }),
        vscode.workspace.onDidOpenTextDocument(function (document) {
            openedDocuments.push(document.uri.toString());
        }),
        vscode.commands.registerCommand("memfs.seed", function () {
            memfs.set("/folder/a.txt", encode("alpha\nbeta\ngamma\n"));
            memfs.set("/other/a.txt", encode("other\n"));
            memfs.set("/b.ts", encode("const b = 1;\n"));
            memfs.set("/refuse.txt", encode("keep\n"));
        }),
        vscode.commands.registerCommand("memfs.read", function (path) {
            const data = memfs.get(path);
            return data === undefined ? null : new TextDecoder().decode(data);
        }),
        vscode.commands.registerCommand("memfs.touch", function (path, text) {
            memfs.set(path, encode(text));
            memfsChanges.fire([{ type: vscode.FileChangeType.Changed, uri: at(path) }]);
        }),
        vscode.commands.registerCommand("memfs.remove", function (path) {
            memfs.delete(path);
            memfsChanges.fire([{ type: vscode.FileChangeType.Deleted, uri: at(path) }]);
        }),
        vscode.commands.registerCommand("fsTab.open", async function (uri) {
            try {
                await vscode.commands.executeCommand("vscode.open", vscode.Uri.parse(uri));
                return { ok: true };
            } catch (error) {
                return { ok: false, message: error.message };
            }
        }),
        vscode.commands.registerCommand("fsTab.show", async function (uri, options) {
            try {
                const editor = await vscode.window.showTextDocument(vscode.Uri.parse(uri), options);
                return { ok: true, uri: editor.document.uri.toString(), languageId: editor.document.languageId };
            } catch (error) {
                return { ok: false, message: error.message };
            }
        }),
        vscode.commands.registerCommand("fsTab.openDocument", async function (uri) {
            openedDocuments.length = 0;
            try {
                const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
                return {
                    ok: true,
                    text: document.getText(),
                    languageId: document.languageId,
                    openedBefore: openedDocuments.slice(),
                    inTextDocuments: vscode.workspace.textDocuments.includes(document),
                };
            } catch (error) {
                return {
                    ok: false,
                    message: error.message,
                    openedBefore: openedDocuments.slice(),
                    inTextDocuments: vscode.workspace.textDocuments.some(function (document) {
                        return document.uri.toString() === uri;
                    }),
                };
            }
        }),
        vscode.commands.registerCommand("fsTab.document", function (uri) {
            const document = vscode.workspace.textDocuments.find(function (candidate) {
                return candidate.uri.toString() === uri;
            });
            return document === undefined ? null : { text: document.getText(), isDirty: document.isDirty };
        }),
        vscode.commands.registerCommand("fsTab.keep", function (uri) {
            kept = vscode.workspace.textDocuments.find(function (candidate) {
                return candidate.uri.toString() === uri;
            });
            return kept !== undefined;
        }),
        vscode.commands.registerCommand("fsTab.reopenKept", async function () {
            const document = await vscode.workspace.openTextDocument(kept.uri);
            return { same: document === kept, keptClosed: kept.isClosed, isClosed: document.isClosed };
        }),
        vscode.commands.registerCommand("fsTab.insert", function (uri, text) {
            const edit = new vscode.WorkspaceEdit();
            edit.insert(vscode.Uri.parse(uri), new vscode.Position(0, 0), text);
            return vscode.workspace.applyEdit(edit);
        }),
        vscode.commands.registerCommand("fsTab.save", async function (uri) {
            const document = vscode.workspace.textDocuments.find(function (candidate) {
                return candidate.uri.toString() === uri;
            });
            return document.save();
        }),
        vscode.commands.registerCommand("fsTab.saveEvents", function () {
            return saveEvents.slice();
        }),
    );
};
