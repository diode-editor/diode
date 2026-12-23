"use strict";

const path = require("node:path");

/**
 * Fixture for extensionHost.languageClientFolders.test.ts: a stock `vscode-languageclient` over a server that asks for
 * `workspace/didChangeWorkspaceFolders`. `test.server.folders` returns what the server has been told.
 */
exports.activate = async function activate(context) {
    const vscode = require("vscode");
    const { LanguageClient, TransportKind } = require("vscode-languageclient/node");
    const server = { module: path.join(__dirname, "workspaceFoldersServer.cjs"), transport: TransportKind.stdio };
    const client = new LanguageClient("test.folders", "Folders Server", server, {});
    context.subscriptions.push(
        client,
        vscode.commands.registerCommand("test.server.folders", () => client.sendRequest("test/folders")),
    );
    await client.start();
};
