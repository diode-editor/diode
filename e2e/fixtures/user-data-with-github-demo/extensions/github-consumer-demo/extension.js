"use strict";

exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("githubConsumerDemo.signIn", async function () {
            try {
                const session = await vscode.authentication.getSession("github", ["read:user"], { createIfNone: true });
                vscode.window.showInformationMessage("Hello " + session.account.label);
            } catch (error) {
                vscode.window.showWarningMessage("Sign-in failed: " + error.message);
            }
        }),
    );
};
