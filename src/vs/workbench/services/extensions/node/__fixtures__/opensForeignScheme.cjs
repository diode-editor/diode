"use strict";

/**
 * Fixture for extensionHost.fileSystemActivation.test.ts (#1408): extension B, eager, opens resources of schemes other
 * extensions provide only once `onFileSystem:<scheme>` activates them. Reports what it saw instead of throwing.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const report = function (promise) {
        return promise.then(
            function (value) {
                return { ok: true, value: value };
            },
            function (error) {
                return { ok: false, message: String(error && error.message) };
            },
        );
    };
    context.subscriptions.push(
        vscode.commands.registerCommand("foreign.open", function (uri) {
            return report(
                Promise.resolve(vscode.commands.executeCommand("vscode.open", vscode.Uri.parse(uri))).then(function () {
                    return null;
                }),
            );
        }),
        vscode.commands.registerCommand("foreign.openDocument", function (uri) {
            return report(
                Promise.resolve(vscode.workspace.openTextDocument(vscode.Uri.parse(uri))).then(function (document) {
                    return document.getText();
                }),
            );
        }),
        vscode.commands.registerCommand("foreign.activations", function () {
            return globalThis.memfsActivations || 0;
        }),
    );
};
