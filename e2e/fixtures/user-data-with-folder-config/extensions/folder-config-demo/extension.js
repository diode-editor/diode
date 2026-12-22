"use strict";

/**
 * Reads a `resource` setting with the scope of the active file, as ESLint does, and writes it back with
 * `ConfigurationTarget.WorkspaceFolder`. The status bar item is redrawn only by an event that affects that file.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    const activeUri = () => vscode.window.activeTextEditor?.document.uri;
    const render = () => {
        const config = vscode.workspace.getConfiguration("folderConfigDemo", activeUri());
        item.text = `label=${config.get("label")} folder=${String(config.inspect("label").workspaceFolderValue)}`;
    };
    render();
    item.show();
    context.subscriptions.push(
        item,
        vscode.window.onDidChangeActiveTextEditor(render),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration("folderConfigDemo.label", activeUri())) render();
        }),
        vscode.commands.registerCommand("folderConfigDemo.write", () =>
            vscode.workspace
                .getConfiguration("folderConfigDemo", activeUri())
                .update("label", "written", vscode.ConfigurationTarget.WorkspaceFolder),
        ),
    );
};
