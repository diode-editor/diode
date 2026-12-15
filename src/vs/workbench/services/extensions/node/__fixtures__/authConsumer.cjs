"use strict";

/**
 * Fixture for extensionHost.authentication.test.ts: asks for sessions as an extension does.
 * `test.authConsumer.getSession` answers `{ account, token }`, `null` for no session or `{ error }`;
 * `learnMore` comes as a string and becomes a `Uri` here.
 */
const vscode = require("vscode");

exports.activate = function activate(context) {
    const events = [];
    context.subscriptions.push(
        vscode.authentication.onDidChangeSessions(function (e) {
            events.push(e.provider.id + "/" + e.provider.label);
        }),
        vscode.commands.registerCommand("test.authConsumer.getSession", async function (providerId, scopes, options) {
            const opts = Object.assign({}, options);
            for (const key of ["createIfNone", "forceNewSession"]) {
                if (opts[key] && typeof opts[key] === "object" && typeof opts[key].learnMore === "string") {
                    opts[key] = Object.assign({}, opts[key], { learnMore: vscode.Uri.parse(opts[key].learnMore) });
                }
            }
            try {
                const session = await vscode.authentication.getSession(providerId, scopes, opts);
                return session === undefined ? null : { account: session.account.label, token: session.accessToken };
            } catch (error) {
                return { error: error.message };
            }
        }),
        vscode.commands.registerCommand("test.authConsumer.twice", async function (providerId) {
            const [a, b] = await Promise.all([
                vscode.authentication.getSession(providerId, ["x", "y"], { createIfNone: true }),
                vscode.authentication.getSession(providerId, ["y", "x"], { createIfNone: true }),
            ]);
            return a === b;
        }),
        vscode.commands.registerCommand("test.authConsumer.getAccounts", async function (providerId) {
            try {
                const accounts = await vscode.authentication.getAccounts(providerId);
                return accounts.map(function (a) { return a.label; });
            } catch (error) {
                return { error: error.message };
            }
        }),
        vscode.commands.registerCommand("test.authConsumer.exit", function () {
            setTimeout(function () {
                process.exit(1);
            }, 0);
        }),
        vscode.commands.registerCommand("test.authConsumer.events", function () {
            return events.slice();
        }),
    );
};
