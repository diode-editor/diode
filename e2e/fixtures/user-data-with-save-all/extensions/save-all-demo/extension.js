"use strict";

/**
 * `workspace.saveAll`, as golang.go calls it before `gopls.tidy` and vulncheck; `saveAll(true)` also saves untitled
 * buffers, each through Save As.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const result = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    const run = async (includeUntitled) => {
        const saved = await vscode.workspace.saveAll(includeUntitled);
        result.text = `saveAll: ${String(saved)}`;
        result.show();
    };
    context.subscriptions.push(
        result,
        vscode.commands.registerCommand("saveAllDemo.run", () => run(false)),
        vscode.commands.registerCommand("saveAllDemo.runIncludingUntitled", () => run(true)),
    );
};
