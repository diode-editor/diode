"use strict";

/** `a.ts` is a yellow `M`; the command turns it into a green `U` through `onDidChangeFileDecorations`. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const changed = new vscode.EventEmitter();
    let answer = { badge: "M", color: new vscode.ThemeColor("gitDecoration.modifiedResourceForeground") };
    context.subscriptions.push(
        changed,
        vscode.window.registerFileDecorationProvider({
            onDidChangeFileDecorations: changed.event,
            provideFileDecoration: function (uri) {
                return uri.path.endsWith("/a.ts") ? answer : undefined;
            },
        }),
        vscode.commands.registerCommand("tabDecorations.untracked", function () {
            answer = { badge: "U", color: new vscode.ThemeColor("gitDecoration.untrackedResourceForeground") };
            changed.fire(undefined);
        }),
    );
};
