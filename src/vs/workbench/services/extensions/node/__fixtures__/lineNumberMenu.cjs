"use strict";

/**
 * Fixture for extensionHost.lineNumberMenu.test.ts: the items of `editor/lineNumber/context` (the manifest is in the
 * test). Each command remembers what it got — `test.lineMenu.last` answers with it — and Mark/Unmark keep the marked
 * lines in `lineMenuTest.lines` through `setContext`, as Bookmarks does; the test sets the line marked at the start.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    let last = null;
    let marked = [2];
    const remember = (command) => (...args) => {
        const [arg] = args;
        last = {
            command,
            argCount: args.length,
            lineNumber: arg.lineNumber,
            isUri: arg.uri instanceof vscode.Uri,
            fsPath: arg.uri.fsPath,
            uri: arg.uri.toString(),
        };
        if (command === "mark") marked = [...marked, arg.lineNumber];
        if (command === "unmark") marked = marked.filter((line) => line !== arg.lineNumber);
        return vscode.commands.executeCommand("setContext", "lineMenuTest.lines", marked);
    };
    for (const command of ["third", "mark", "unmark", "inner"]) {
        context.subscriptions.push(vscode.commands.registerCommand(`test.lineMenu.${command}`, remember(command)));
    }
    context.subscriptions.push(vscode.commands.registerCommand("test.lineMenu.last", () => last));
};
