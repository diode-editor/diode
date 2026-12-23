"use strict";

const { createConnection, ProposedFeatures } = require("vscode-languageserver/node");

/** The server of workspaceFoldersClient.cjs: records the folders of `initialize` and of every later notification. */
const connection = createConnection(ProposedFeatures.all);
const told = [];
const names = (folders) => folders.map((folder) => folder.name);

connection.onInitialize(({ workspaceFolders }) => {
    told.push({ initial: names(workspaceFolders) });
    return { capabilities: { workspace: { workspaceFolders: { supported: true, changeNotifications: true } } } };
});
connection.onInitialized(() => {
    connection.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
        told.push({ added: names(added), removed: names(removed) });
    });
});
connection.onRequest("test/folders", () => told);
connection.listen();
