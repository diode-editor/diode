"use strict";

/** Channel X gets three lines on activation; the commands clear, replace and hide it. Y is another channel to show. */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const x = vscode.window.createOutputChannel("X");
    const y = vscode.window.createOutputChannel("Y");
    x.appendLine("line one");
    x.appendLine("line two");
    x.appendLine("line three");
    y.appendLine("other channel");
    const commands = {
        "outputDemo.show": () => x.show(),
        "outputDemo.showOther": () => y.show(),
        "outputDemo.clear": () => x.clear(),
        "outputDemo.next": () => x.appendLine("next"),
        "outputDemo.replace": () => x.replace("only"),
        "outputDemo.hide": () => x.hide(),
    };
    context.subscriptions.push(x, y);
    for (const [id, run] of Object.entries(commands)) {
        context.subscriptions.push(vscode.commands.registerCommand(id, run));
    }
};
