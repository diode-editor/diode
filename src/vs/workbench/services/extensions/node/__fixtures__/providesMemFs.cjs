"use strict";

/**
 * Fixture for extensionHost.fileSystem.test.ts (#1406): a writable in-memory provider for the `memfs:`
 * scheme after `MemFS` of vscode-extension-samples `fsprovider-sample` — no `copy`, no mkdirp of its own,
 * the contract's `create`/`overwrite`/`recursive` checks. `memfs.roundtrip` drives folders through
 * `vscode.workspace.fs` (createDirectory → writeFile → readDirectory → copy → rename → delete, and a
 * copy from disk when given a file path), prints the tree to the "MemFS" output channel and returns it.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const entries = new Map([["/", { type: vscode.FileType.Directory }]]);

    function get(uri) {
        const entry = entries.get(uri.path);
        if (entry === undefined) throw vscode.FileSystemError.FileNotFound(uri);
        return entry;
    }
    function assertParent(uri) {
        const parent = uri.path.slice(0, uri.path.lastIndexOf("/")) || "/";
        const entry = entries.get(parent);
        if (entry === undefined || entry.type !== vscode.FileType.Directory) {
            throw vscode.FileSystemError.FileNotFound(parent);
        }
    }
    function under(path, root) {
        return path === root || path.startsWith(root + "/");
    }

    const provider = {
        onDidChangeFile: new vscode.EventEmitter().event,
        watch: function () {
            return new vscode.Disposable(function () {});
        },
        stat: function (uri) {
            const entry = get(uri);
            const size = entry.data === undefined ? 0 : entry.data.length;
            return { type: entry.type, ctime: 0, mtime: 0, size: size };
        },
        readDirectory: function (uri) {
            if (get(uri).type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri);
            const prefix = uri.path === "/" ? "/" : uri.path + "/";
            const result = [];
            for (const [path, entry] of entries) {
                if (path !== "/" && path.startsWith(prefix) && !path.slice(prefix.length).includes("/")) {
                    result.push([path.slice(prefix.length), entry.type]);
                }
            }
            return result;
        },
        createDirectory: function (uri) {
            if (entries.has(uri.path)) throw vscode.FileSystemError.FileExists(uri);
            assertParent(uri);
            entries.set(uri.path, { type: vscode.FileType.Directory });
        },
        readFile: function (uri) {
            const entry = get(uri);
            if (entry.type !== vscode.FileType.File) throw vscode.FileSystemError.FileIsADirectory(uri);
            return entry.data;
        },
        writeFile: function (uri, data, options) {
            const entry = entries.get(uri.path);
            if (entry === undefined && !options.create) throw vscode.FileSystemError.FileNotFound(uri);
            if (entry !== undefined && !options.overwrite) throw vscode.FileSystemError.FileExists(uri);
            assertParent(uri);
            entries.set(uri.path, { type: vscode.FileType.File, data: data });
        },
        delete: function (uri, options) {
            get(uri);
            const doomed = [...entries.keys()].filter(function (p) {
                return under(p, uri.path);
            });
            if (doomed.length > 1 && !options.recursive) throw vscode.FileSystemError.NoPermissions(uri);
            for (const p of doomed) entries.delete(p);
        },
        rename: function (oldUri, newUri, options) {
            get(oldUri);
            if (entries.has(newUri.path) && !options.overwrite) throw vscode.FileSystemError.FileExists(newUri);
            for (const [p, entry] of [...entries]) {
                if (under(p, oldUri.path)) {
                    entries.delete(p);
                    entries.set(newUri.path + p.slice(oldUri.path.length), entry);
                }
            }
        },
    };

    const output = vscode.window.createOutputChannel("MemFS");
    const fs = vscode.workspace.fs;
    const at = function (path) {
        return vscode.Uri.parse("memfs:" + path);
    };

    async function tree(path) {
        const lines = [];
        for (const [name, type] of await fs.readDirectory(at(path))) {
            const child = (path === "/" ? "" : path) + "/" + name;
            if (type === vscode.FileType.Directory) {
                lines.push(child + "/");
                lines.push(...(await tree(child)));
            } else {
                lines.push(child + " = " + new TextDecoder().decode(await fs.readFile(at(child))));
            }
        }
        return lines;
    }

    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider("memfs", provider, { isCaseSensitive: true }),
        output,
        vscode.commands.registerCommand("memfs.roundtrip", async function (diskFile) {
            const encode = function (text) {
                return new TextEncoder().encode(text);
            };
            await fs.createDirectory(at("/project/src"));
            await fs.writeFile(at("/project/src/main.ts"), encode("main"));
            await fs.writeFile(at("/project/docs/readme.md"), encode("readme"));
            const listed = await fs.readDirectory(at("/project"));
            await fs.copy(at("/project/src"), at("/backup/src"));
            await fs.rename(at("/project/docs"), at("/archive/docs"));
            await fs.delete(at("/project/src/main.ts"));
            const fromDisk = typeof diskFile === "string" ? vscode.Uri.file(diskFile) : vscode.workspace.workspaceFolders?.[0]?.uri;
            if (fromDisk !== undefined) {
                const name = fromDisk.path.slice(fromDisk.path.lastIndexOf("/") + 1);
                await fs.copy(fromDisk, at("/imported/" + name));
            }
            const result = { listed: listed, tree: await tree("/") };
            output.appendLine("readDirectory(memfs:/project) = " + JSON.stringify(listed));
            for (const line of result.tree) output.appendLine(line);
            output.show(true);
            return result;
        }),
    );
};
