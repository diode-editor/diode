"use strict";

/** Fixture for extensionHost.multiRootPaths.test.ts: the path methods of `workspace` in a window of several folders. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const { workspace } = vscode;

    // Both are created once: folders come and go under the string pattern.
    const seen = [];
    const everywhere = workspace.createFileSystemWatcher("**/*.x");
    everywhere.onDidCreate((uri) => seen.push("any " + uri.fsPath));
    const second = workspace.createFileSystemWatcher(
        new vscode.RelativePattern(workspace.workspaceFolders[1] ?? workspace.workspaceFolders[0], "**/*.x"),
    );
    second.onDidCreate((uri) => seen.push("second " + uri.fsPath));

    context.subscriptions.push(
        everywhere,
        second,
        vscode.commands.registerCommand("test.seen", () => [process.pid, ...seen]),
        vscode.commands.registerCommand("test.paths", (fsPath) => {
            const uri = vscode.Uri.file(fsPath);
            return [
                workspace.getWorkspaceFolder(uri)?.name ?? null,
                workspace.asRelativePath(uri),
                workspace.asRelativePath(uri, false),
            ];
        }),
        vscode.commands.registerCommand("test.find", async (include, folderIndex) => {
            const pattern =
                folderIndex === undefined
                    ? include
                    : new vscode.RelativePattern(workspace.workspaceFolders[folderIndex], include);
            return (await workspace.findFiles(pattern)).map((uri) => uri.fsPath).sort();
        }),
    );
};
