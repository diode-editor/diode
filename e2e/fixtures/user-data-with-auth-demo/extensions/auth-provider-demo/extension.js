"use strict";

/** Signs in with a user name typed into an InputBox, like HCP Terraform's token sign-in; keeps sessions in memory. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const sessions = [];
    const changes = new vscode.EventEmitter();

    context.subscriptions.push(
        vscode.authentication.registerAuthenticationProvider("demo-auth", "Demo Cloud", {
            onDidChangeSessions: changes.event,
            getSessions: function () {
                return Promise.resolve(sessions);
            },
            createSession: async function (scopes) {
                const name = await vscode.window.showInputBox({
                    title: "Demo Cloud",
                    prompt: "User name to sign in with",
                    ignoreFocusOut: true,
                });
                if (!name) throw new Error("Sign-in cancelled");
                const session = { id: name, accessToken: "token-" + name, account: { id: name, label: name }, scopes: scopes };
                sessions.push(session);
                changes.fire({ added: [session], removed: [], changed: [] });
                return session;
            },
            removeSession: function (id) {
                const index = sessions.findIndex(function (session) {
                    return session.id === id;
                });
                if (index === -1) return Promise.resolve();
                const removed = sessions.splice(index, 1);
                changes.fire({ added: [], removed: removed, changed: [] });
                return Promise.resolve();
            },
        }),
    );
};
