"use strict";

/** `workspace.saveAs` of the active editor's document; the status bar shows the file name it went to. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const result = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    context.subscriptions.push(
        result,
        vscode.commands.registerCommand("saveAsDemo.run", async () => {
            const document = vscode.window.activeTextEditor?.document;
            if (document === undefined) return;
            const saved = await vscode.workspace.saveAs(document.uri);
            result.text = `saveAs: ${saved === undefined ? "undefined" : saved.path.split("/").pop()}`;
            result.show();
        }),
    );
};
