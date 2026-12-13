"use strict";

/**
 * Overrides `type`, as vim does: every typed key comes here as `{ text }`, and the extension types it in upper case
 * through `default:type`. The status bar counts the keys it got, so the frame shows they did not bypass it.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    let keys = 0;
    status.text = "UPPER: 0 keys";
    status.show();
    context.subscriptions.push(
        status,
        vscode.commands.registerCommand("type", (args) => {
            keys++;
            status.text = `UPPER: ${keys} keys`;
            return vscode.commands.executeCommand("default:type", { text: args.text.toUpperCase() });
        }),
    );
};
