"use strict";

/**
 * Fixture for extensionHost.typescriptLsp.plugins.test.ts: configures a tsserver plugin the way lit-plugin and
 * styled-components do — through the upstream TypeScript extension's id and its `getAPI(0)`.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("test.configureTsPluginThroughApi", (pluginName, configuration) => {
            const typescript = vscode.extensions.getExtension("vscode.typescript-language-features");
            const api = typescript.exports.getAPI(0);
            api.configurePlugin(pluginName, configuration);
            return { id: typescript.id, apiV1: typescript.exports.getAPI(1) === undefined ? "undefined" : "defined" };
        }),
    );
};
