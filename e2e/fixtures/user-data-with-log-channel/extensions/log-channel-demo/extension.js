"use strict";

/** Writes the same lines on activation and on the command; the status bar shows the channel's level and the window's. */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const channel = vscode.window.createOutputChannel("Log Demo", { log: true });
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    const showLevel = () => {
        status.text = `log:${vscode.LogLevel[channel.logLevel]} env:${vscode.LogLevel[vscode.env.logLevel]}`;
    };
    const write = () => {
        channel.info("a", { b: 1 }, 2);
        channel.error(new Error("boom"));
        channel.debug("hidden until Debug");
        channel.trace("hidden until Trace");
    };
    showLevel();
    status.show();
    context.subscriptions.push(
        channel,
        status,
        channel.onDidChangeLogLevel(showLevel),
        vscode.env.onDidChangeLogLevel(showLevel),
    );
    context.subscriptions.push(
        vscode.commands.registerCommand("logDemo.write", () => {
            write();
            channel.show();
        }),
    );
    write();
};
