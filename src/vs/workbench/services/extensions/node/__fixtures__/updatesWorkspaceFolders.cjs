"use strict";

/**
 * Fixture for extensionHost.updateWorkspaceFolders.test.ts: `workspace.updateWorkspaceFolders` through a REAL
 * subprocess. Every command returns what the API returned and the list the extension sees right after it.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const seen = () => (vscode.workspace.workspaceFolders || []).map((folder) => folder.name).join(",");
    const update = (start, deleteCount, ...folders) => {
        const ok = vscode.workspace.updateWorkspaceFolders(
            start,
            deleteCount,
            ...folders.map(([folderPath, name]) => ({ uri: vscode.Uri.file(folderPath), name })),
        );
        return `${ok} ${seen()}`;
    };
    let events = 0;
    context.subscriptions.push(
        vscode.workspace.onDidChangeWorkspaceFolders(() => events++),
        // golang.go's "Go: Add Package to Workspace": at the end, `deleteCount` = null.
        vscode.commands.registerCommand("test.addFolder", (folderPath, name) =>
            update((vscode.workspace.workspaceFolders || []).length, null, [folderPath, name]),
        ),
        vscode.commands.registerCommand("test.updateFolders", update),
        vscode.commands.registerCommand("test.twice", (first, second) => [
            update(1, 0, [first]),
            update(2, 0, [second]),
        ]),
        vscode.commands.registerCommand("test.seen", () => `${process.pid} ${events} ${seen()}`),
    );
};
