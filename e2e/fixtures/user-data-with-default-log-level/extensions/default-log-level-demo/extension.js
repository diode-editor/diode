"use strict";

/** The window's level and the one of the "Demo" log channel, always visible in the status bar. */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const channel = vscode.window.createOutputChannel("Demo", { log: true });
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    const render = () => {
        item.text = `env:${vscode.LogLevel[vscode.env.logLevel]} demo:${vscode.LogLevel[channel.logLevel]}`;
    };
    render();
    item.show();
    channel.trace("first line of the channel");
    context.subscriptions.push(
        channel,
        item,
        vscode.env.onDidChangeLogLevel(render),
        channel.onDidChangeLogLevel(render),
    );
};
