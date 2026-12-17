"use strict";

/**
 * Fixture for extensionHost.authentication.test.ts: two sign-in providers held in memory.
 * `test.auth` has one account, `test.multi` several. `createSession` signs in to the
 * account `test.authProvider.setNext` named (`"throw"` makes it and `removeSession` fail, `"wait"` makes it hang);
 * `test.authProvider.seed` adds sessions without a sign-in.
 */
const vscode = require("vscode");

exports.activate = function activate(context) {
    const sessions = { "test.auth": [], "test.multi": [] };
    const emitters = { "test.auth": new vscode.EventEmitter(), "test.multi": new vscode.EventEmitter() };
    let next = "alice";
    let counter = 0;

    function makeSession(providerId, label, scopes) {
        counter += 1;
        return { id: providerId + "-" + counter, accessToken: "token-" + label, account: { id: label, label: label }, scopes: scopes.slice() };
    }

    function provider(providerId) {
        return {
            onDidChangeSessions: emitters[providerId].event,
            getSessions: function (scopes, options) {
                return Promise.resolve(
                    sessions[providerId].filter(function (s) {
                        const accountMatches = !options || !options.account || options.account.label === s.account.label;
                        const scopesMatch = !scopes || scopes.every(function (scope) { return s.scopes.includes(scope); });
                        return accountMatches && scopesMatch;
                    }),
                );
            },
            createSession: function (scopes, options) {
                if (next === "throw") return Promise.reject(new Error("the provider failed to sign in"));
                if (next === "wait") return new Promise(function () {});
                const label = options && options.account && next === "requested" ? options.account.label : next;
                const session = makeSession(providerId, label, scopes);
                sessions[providerId].push(session);
                emitters[providerId].fire({ added: [session], removed: [], changed: [] });
                return Promise.resolve(session);
            },
            removeSession: function (id) {
                if (next === "throw") return Promise.reject(new Error("the provider failed to sign out"));
                const removed = sessions[providerId].filter(function (s) { return s.id === id; });
                sessions[providerId] = sessions[providerId].filter(function (s) { return s.id !== id; });
                emitters[providerId].fire({ added: [], removed: removed, changed: [] });
                return Promise.resolve();
            },
        };
    }

    context.subscriptions.push(
        vscode.authentication.registerAuthenticationProvider("test.auth", "Test Auth", provider("test.auth")),
        vscode.authentication.registerAuthenticationProvider("test.multi", "Test Multi", provider("test.multi"), {
            supportsMultipleAccounts: true,
        }),
        vscode.commands.registerCommand("test.authProvider.setNext", function (label) {
            next = label;
        }),
        vscode.commands.registerCommand("test.authProvider.seed", function (providerId, label, scopes) {
            sessions[providerId].push(makeSession(providerId, label, scopes || []));
        }),
        vscode.commands.registerCommand("test.authProvider.fireChange", function (providerId) {
            emitters[providerId].fire({ added: [], removed: [], changed: [] });
        }),
        vscode.commands.registerCommand("test.authProvider.registerAgain", function () {
            vscode.authentication.registerAuthenticationProvider("test.auth", "Again", provider("test.auth"));
        }),
    );
};
