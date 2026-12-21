"use strict";

/**
 * "MemFS Demo: Open Files" opens `rofs:/readme.md`, `memfs:/locked.txt` and `memfs:/folder/a.txt` as three tabs. Their provider, `memfs-demo`,
 * is not active yet: the first open activates it by `onFileSystem:<scheme>` and waits for its provider.
 * "MemFS Demo: Read Through workspace.fs" reads `memfs:/folder/a.txt` with `workspace.fs.readFile` instead, which
 * activates `memfs-demo` the same way, and writes the text (or the error's code) to the "MemFS Reader" output channel.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("memfsDemo.open", async () => {
            await vscode.window.showTextDocument(vscode.Uri.parse("rofs:/readme.md"), { preview: false });
            await vscode.window.showTextDocument(vscode.Uri.parse("memfs:/locked.txt"), { preview: false });
            await vscode.window.showTextDocument(vscode.Uri.parse("memfs:/folder/a.txt"), { preview: false });
        }),
        vscode.commands.registerCommand("memfsDemo.read", async () => {
            const channel = vscode.window.createOutputChannel("MemFS Reader");
            context.subscriptions.push(channel);
            try {
                const bytes = await vscode.workspace.fs.readFile(vscode.Uri.parse("memfs:/folder/a.txt"));
                channel.appendLine(
                    "read memfs:/folder/a.txt: " + new TextDecoder().decode(bytes).trim().split("\n").join(" "),
                );
            } catch (error) {
                channel.appendLine("read failed: " + (error && error.code));
            }
            channel.show();
        }),
    );
};
