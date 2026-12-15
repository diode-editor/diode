"use strict";

/**
 * Two in-memory file systems after `MemFS` of vscode-extension-samples `fsprovider-sample`, without a workspace
 * folder of their own: `memfs:` is writable, `rofs:` read-only. "MemFS Demo: Open Files" opens `rofs:/readme.md`
 * and `memfs:/folder/a.txt` as two tabs; the status bar shows what the provider last received from a save.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const encode = (text) => new TextEncoder().encode(text);

    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.text = "memfs:-";
    status.show();
    context.subscriptions.push(status);

    function provider(files, onWrite) {
        const emitter = new vscode.EventEmitter();
        return {
            onDidChangeFile: emitter.event,
            watch: () => new vscode.Disposable(() => undefined),
            stat: (uri) => {
                const data = files.get(uri.path);
                if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
                return { type: vscode.FileType.File, ctime: 0, mtime: Date.now(), size: data.length };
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

    const memfs = new Map([["/folder/a.txt", encode("alpha\nbeta\ngamma\n")]]);
    const rofs = new Map([["/readme.md", encode("# Read me\n\nThis file system is read-only.\n")]]);
    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider(
            "memfs",
            provider(memfs, (text) => {
                status.text = "memfs:saved:" + text.split("\n")[0].split(" ")[0];
            }),
            { isCaseSensitive: true },
        ),
        vscode.workspace.registerFileSystemProvider(
            "rofs",
            provider(rofs, () => undefined),
            { isReadonly: true },
        ),
        vscode.commands.registerCommand("memfsDemo.open", async () => {
            await vscode.window.showTextDocument(vscode.Uri.parse("rofs:/readme.md"), { preview: false });
            await vscode.window.showTextDocument(vscode.Uri.parse("memfs:/folder/a.txt"), { preview: false });
        }),
    );
};
