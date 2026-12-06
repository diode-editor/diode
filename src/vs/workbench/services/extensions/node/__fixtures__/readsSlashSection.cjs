"use strict";

/**
 * Fixture for extensionHost.slashSectionChange.test.ts. Reads `js/ts.suggest.paths` the way the
 * built-in TypeScript does (upstream `readUnifiedConfig`): `inspect` of the `js/ts` section, plus
 * the deprecated `typescript.suggest.paths`.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("test.slashSection.read", () => {
            const unified = vscode.workspace.getConfiguration("js/ts").inspect("suggest.paths");
            return {
                unifiedWorkspaceValue: unified?.workspaceValue ?? null,
                unifiedValue: vscode.workspace.getConfiguration("js/ts").get("suggest.paths"),
                typescript: vscode.workspace.getConfiguration("typescript").get("suggest.paths"),
            };
        }),
    );
};
