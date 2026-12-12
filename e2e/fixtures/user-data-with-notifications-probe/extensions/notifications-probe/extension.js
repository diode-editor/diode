"use strict";

/**
 * The answer is printed to Output: the toast shows the question, but whether the clicked button made it back to
 * the extension is visible only by the extension's own trace.
 */

/** How the answer is printed: closing without a choice is a separate outcome. */
function describe(value) {
    if (value === undefined) return "closed without a choice";
    if (typeof value === "string") return value;
    return "item:" + value.title;
}

exports.activate = function activate(context) {
    const vscode = require("vscode");

    const channel = vscode.window.createOutputChannel("Diode Notify");
    context.subscriptions.push(channel);
    channel.show(true);

    const register = function (id, run) {
        context.subscriptions.push(vscode.commands.registerCommand(id, run));
    };


    register("diodeNotify.info", function () {
        vscode.window.showInformationMessage("Ruff: formatted 3 files");
    });

    register("diodeNotify.warning", function () {
        vscode.window.showWarningMessage("ESLint: config not found, using defaults");
    });

    register("diodeNotify.error", function () {
        vscode.window.showErrorMessage("tsserver: crashed 3 times in the last minute");
    });

    // A `[label](command:...)` link runs the command with its JSON arguments; the toast stays.
    register("diodeNotify.linkRan", function () {
        channel.appendLine("Link ran with: " + JSON.stringify(Array.prototype.slice.call(arguments)));
    });

    register("diodeNotify.link", function () {
        vscode.window.showInformationMessage(
            "Build done. [Show log](command:diodeNotify.linkRan?%5B%22log%22%2C1%5D) or [site](https://example.com)",
        );
    });

    register("diodeNotify.askLink", async function () {
        const answer = await vscode.window.showWarningMessage(
            "Index is stale. [Why?](command:diodeNotify.linkRan?%5B%22why%22%5D)",
            "Reindex",
        );
        channel.appendLine("Ask with link returned: " + describe(answer));
    });

    register("diodeNotify.many", function () {
        vscode.window.showInformationMessage("Message one");
        vscode.window.showInformationMessage("Message two");
        vscode.window.showInformationMessage("Message three");
        vscode.window.showInformationMessage("Message four");
        vscode.window.showInformationMessage("Message five");
    });

    // A message without buttons must NOT hang the extension: the promise resolves
    // right on show, and this line appears in Output immediately.
    register("diodeNotify.awaitError", async function () {
        const answer = await vscode.window.showErrorMessage("Sticky error stays on screen");
        channel.appendLine("Await error returned: " + describe(answer));
    });


    // Verbatim the Supermaven case: the only door to the extension's sign-up.
    register("diodeNotify.ask", async function () {
        const answer = await vscode.window.showWarningMessage(
            "Thank you for installing Supermaven! Click 'Activate' to set up a Supermaven Pro subscription, or click 'Use free version' to use the Free Tier",
            "Activate",
            "Use free version",
        );
        channel.appendLine("Ask returned: " + describe(answer));
    });

    // Buttons as objects (`MessageItem`), not strings: the extension must
    // get back ITS OWN object, not one rebuilt over the wire.
    register("diodeNotify.askItems", async function () {
        const retry = { title: "Retry" };
        const cancel = { title: "Cancel", isCloseAffordance: true };
        const answer = await vscode.window.showErrorMessage("Upload failed", retry, cancel);
        channel.appendLine("Items returned: " + describe(answer) + (answer === retry ? " (same object)" : ""));
    });

    register("diodeNotify.askModal", async function () {
        const answer = await vscode.window.showWarningMessage(
            "Delete 12 files permanently?",
            { modal: true, detail: "This action cannot be undone." },
            "Delete",
            { title: "Cancel", isCloseAffordance: true },
        );
        channel.appendLine("Modal returned: " + describe(answer));
    });

    // Two questions in a row: the second waits its turn until the first is answered.
    register("diodeNotify.askTwice", function () {
        void vscode.window.showInformationMessage("First question", "One").then(function (answer) {
            channel.appendLine("First returned: " + describe(answer));
        });
        void vscode.window.showInformationMessage("Second question", "Two").then(function (answer) {
            channel.appendLine("Second returned: " + describe(answer));
        });
    });


    register("diodeNotify.openExternal", async function () {
        const opened = await vscode.env.openExternal(vscode.Uri.parse("https://example.com/activate?token=42"));
        channel.appendLine("openExternal returned: " + String(opened));
    });

    register("diodeNotify.clipboard", async function () {
        await vscode.env.clipboard.writeText("clipboard-from-extension");
        const text = await vscode.env.clipboard.readText();
        channel.appendLine("clipboard readText: " + text);
    });

    // A Notification progress with Cancel: 2% every half second, so a frame catches it half-way.
    // What `withProgress` resolved to goes to Output — the token, not the toast, says it was cancelled.
    register("diodeNotify.longProgress", async function () {
        const outcome = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: "Diode Notify", cancellable: true },
            function (progress, token) {
                return new Promise(function (resolve) {
                    let step = 0;
                    const timer = setInterval(function () {
                        step++;
                        progress.report({ message: "Long Progress step " + step, increment: 2 });
                        if (step === 50) {
                            clearInterval(timer);
                            resolve("done");
                        }
                    }, 500);
                    token.onCancellationRequested(function () {
                        clearInterval(timer);
                        resolve("cancelled");
                    });
                });
            },
        );
        channel.appendLine("Long progress: " + outcome);
    });
};
