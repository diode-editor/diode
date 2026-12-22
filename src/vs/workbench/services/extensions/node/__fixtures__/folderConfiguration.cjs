"use strict";

/**
 * Fixture for extensionHost.folderConfiguration.test.ts: settings through the scopes of two folders. Everything a
 * test asks for is read at the moment of the command or of the event; the events are collected until asked for.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const events = [];
    const scopeOf = (path) => (path === null ? undefined : vscode.Uri.file(path));
    const read = (path) => {
        const config = vscode.workspace.getConfiguration("test.folder", scopeOf(path));
        const inspect = config.inspect("size");
        return {
            value: config.get("size") ?? null,
            workspaceValue: inspect.workspaceValue ?? null,
            workspaceFolderValue: inspect.workspaceFolderValue ?? null,
        };
    };
    let watched = [];
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            const affects = (scope) => event.affectsConfiguration("test.folder.size", scope);
            events.push({ settings: affects(), scopes: watched.map((path) => affects(vscode.Uri.file(path))) });
        }),
        vscode.workspace.onDidChangeWorkspaceFolders((event) => {
            events.push({ added: event.added.map((folder) => read(folder.uri.fsPath).value) });
        }),
        vscode.commands.registerCommand("test.folder.watch", (paths) => {
            watched = paths;
        }),
        vscode.commands.registerCommand("test.folder.events", () => events.splice(0)),
        vscode.commands.registerCommand("test.folder.read", read),
        vscode.commands.registerCommand("test.folder.readFolders", () =>
            vscode.workspace.workspaceFolders.map((folder) =>
                vscode.workspace.getConfiguration("test.folder", folder).get("size"),
            ),
        ),
        // (path of the scope, value, target): the answer is read through the same configuration object and a new one.
        vscode.commands.registerCommand("test.folder.update", async (path, value, target) => {
            const config = vscode.workspace.getConfiguration("test.folder", scopeOf(path));
            try {
                await config.update("size", value, target === null ? undefined : target);
            } catch (error) {
                return { error: error.message };
            }
            return { same: config.get("size"), ...read(path) };
        }),
        vscode.commands.registerCommand("test.folder.target", () => vscode.ConfigurationTarget.WorkspaceFolder),
    );
};
