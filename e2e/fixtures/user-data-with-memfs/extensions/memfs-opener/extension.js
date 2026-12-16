"use strict";

/**
 * "MemFS Demo: Open Files" opens `rofs:/readme.md`, `memfs:/locked.txt` and `memfs:/folder/a.txt` as three tabs. Their provider, `memfs-demo`,
 * is not active yet: the first open activates it by `onFileSystem:<scheme>` and waits for its provider.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("memfsDemo.open", async () => {
            await vscode.window.showTextDocument(vscode.Uri.parse("rofs:/readme.md"), { preview: false });
            await vscode.window.showTextDocument(vscode.Uri.parse("memfs:/locked.txt"), { preview: false });
            await vscode.window.showTextDocument(vscode.Uri.parse("memfs:/folder/a.txt"), { preview: false });
        }),
    );
};
