"use strict";

exports.activate = function activate(context) {
    const vscode = require("vscode");

    /** A passive request, as HCP Terraform's panels ask: no question, a request in the Accounts entry instead. */
    async function greetIfSignedIn() {
        const session = await vscode.authentication.getSession("demo-auth", ["read"], { createIfNone: false });
        if (session) vscode.window.showInformationMessage("Hello " + session.account.label);
    }

    context.subscriptions.push(
        vscode.commands.registerCommand("authConsumerDemo.signIn", async function () {
            try {
                const session = await vscode.authentication.getSession("demo-auth", ["read"], { createIfNone: true });
                vscode.window.showInformationMessage("Hello " + session.account.label);
            } catch (error) {
                vscode.window.showWarningMessage("Sign-in failed: " + error.message);
            }
        }),
        vscode.commands.registerCommand("authConsumerDemo.checkSession", greetIfSignedIn),
        vscode.authentication.onDidChangeSessions(function (e) {
            if (e.provider.id === "demo-auth") void greetIfSignedIn();
        }),
    );
};
