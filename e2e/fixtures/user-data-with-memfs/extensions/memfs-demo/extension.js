"use strict";

/**
 * Two in-memory file systems after `MemFS` of vscode-extension-samples `fsprovider-sample`, without a workspace
 * folder of their own: `memfs:` is writable, `rofs:` read-only. Activates only on `onFileSystem:memfs`/`rofs`: the
 * first open from `memfs-opener` wakes it. The status bar shows what the provider last received from a save.
 * `memfs:/locked.txt` is one file the writable provider marks read-only by `FilePermission.Readonly` in its stat.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const encode = (text) => new TextEncoder().encode(text);

    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.text = "memfs:-";
    status.show();
    context.subscriptions.push(status);

    function provider(files, onWrite, locked = new Set()) {
        const emitter = new vscode.EventEmitter();
        return {
            onDidChangeFile: emitter.event,
            watch: () => new vscode.Disposable(() => undefined),
            stat: (uri) => {
                const data = files.get(uri.path);
                if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
                const stat = { type: vscode.FileType.File, ctime: 0, mtime: Date.now(), size: data.length };
                if (locked.has(uri.path)) stat.permissions = vscode.FilePermission.Readonly;
                return stat;
            },
            readDirectory: () => [],
            createDirectory: () => undefined,
            readFile: (uri) => {
                const data = files.get(uri.path);
                if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
                return data;
            },
            writeFile: (uri, content) => {
                files.set(uri.path, content);
                emitter.fire([{ type: vscode.FileChangeType.Changed, uri }]);
                onWrite(new TextDecoder().decode(content));
            },
            delete: (uri) => {
                files.delete(uri.path);
            },
            rename: () => undefined,
        };
    }

    const memfs = new Map([
        ["/folder/a.txt", encode("alpha\nbeta\ngamma\n")],
        ["/locked.txt", encode("# Locked\n\nThe provider marks this file read-only.\n")],
    ]);
    const rofs = new Map([["/readme.md", encode("# Read me\n\nThis file system is read-only.\n")]]);
    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider(
            "memfs",
            provider(
                memfs,
                (text) => {
                    status.text = "memfs:saved:" + text.split("\n")[0].split(" ")[0];
                },
                new Set(["/locked.txt"]),
            ),
            { isCaseSensitive: true },
        ),
        vscode.workspace.registerFileSystemProvider(
            "rofs",
            provider(rofs, () => undefined),
            { isReadonly: true },
        ),
    );
};
