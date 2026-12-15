"use strict";

/**
 * Fixture for extensionHost.fileSystem.edges.test.ts (#1406): a `failfs:` provider whose methods throw a
 * plain `Error`, an `Error` named like a code and a string. `failfs.probe` calls `vscode.workspace.fs`
 * and returns what the extension sees: `instanceof vscode.FileSystemError`, `code`, `message`.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const named = function (name, message) {
        const e = new Error(message);
        e.name = name;
        return e;
    };
    const provider = {
        onDidChangeFile: new vscode.EventEmitter().event,
        watch: function () {
            return new vscode.Disposable(function () {});
        },
        stat: function () {
            throw new Error("plain stat");
        },
        readDirectory: function () {
            throw named("FileNotFound", "named readDirectory");
        },
        createDirectory: function () {
            throw "string createDirectory";
        },
        readFile: function () {
            throw vscode.FileSystemError.NoPermissions("own readFile");
        },
        writeFile: function () {},
        delete: function () {},
        rename: function () {},
    };
    const at = function (path) {
        return vscode.Uri.parse("failfs:" + path);
    };
    const fs = vscode.workspace.fs;
    async function seen(call) {
        try {
            await call();
            return "resolved";
        } catch (e) {
            return { isFileSystemError: e instanceof vscode.FileSystemError, code: e.code, message: e.message };
        }
    }
    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider("failfs", provider),
        vscode.commands.registerCommand("failfs.probe", async function () {
            return {
                stat: await seen(function () {
                    return fs.stat(at("/a"));
                }),
                readDirectory: await seen(function () {
                    return fs.readDirectory(at("/a"));
                }),
                deleteToTrash: await seen(function () {
                    return fs.delete(at("/a"), { useTrash: true });
                }),
                readFile: await seen(function () {
                    return fs.readFile(at("/a"));
                }),
            };
        }),
    );
};
