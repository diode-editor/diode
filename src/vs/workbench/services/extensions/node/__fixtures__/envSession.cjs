"use strict";

/**
 * Fixture for extensionHost.envSession.test.ts: reads `env.sessionId`, `env.isNewAppInstall` and `env.isAppPortable`
 * in activate(), together with its process id, to tell one spawn from another.
 */
const vscode = require("vscode");

exports.activate = function activate(context) {
    const atActivate = {
        pid: process.pid,
        sessionId: vscode.env.sessionId,
        isNewAppInstall: vscode.env.isNewAppInstall,
        isAppPortable: vscode.env.isAppPortable,
    };
    context.subscriptions.push(
        vscode.commands.registerCommand("test.envSession.state", function () {
            return atActivate;
        }),
    );
};
