"use strict";

/**
 * Fixture for extensionHost.notificationLinks.test.ts: a message and a progress toast whose text has
 * `[label](command:…)` links to `probe.linkRan`, which records the arguments it got (`probe.linkRuns`).
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const runs = [];
    let finish;
    context.subscriptions.push(
        vscode.commands.registerCommand("probe.linkRan", function () {
            runs.push(Array.prototype.slice.call(arguments));
        }),
        vscode.commands.registerCommand("probe.linkRuns", function () {
            return runs;
        }),
        vscode.commands.registerCommand("probe.showLinked", function () {
            void vscode.window.showInformationMessage(
                "Build done. [Show log](command:probe.linkRan?%5B%22a%22%2C1%5D)",
                "Retry",
            );
        }),
        vscode.commands.registerCommand("probe.startLinkedProgress", function () {
            void vscode.window.withProgress(
                { location: vscode.ProgressLocation.Notification, title: "[Run](command:probe.linkRan)" },
                function (progress) {
                    progress.report({ message: "see [log](command:probe.linkRan?%5B%22log%22%5D)" });
                    return new Promise(function (resolve) {
                        finish = resolve;
                    });
                },
            );
        }),
        vscode.commands.registerCommand("probe.finishLinkedProgress", function () {
            finish();
        }),
    );
};
