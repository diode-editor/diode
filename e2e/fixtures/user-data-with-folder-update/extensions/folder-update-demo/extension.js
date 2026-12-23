"use strict";

/**
 * Changes the folders of the window as golang.go and vscode-maven do. The status bar item shows the list the extension
 * sees and how many `onDidChangeWorkspaceFolders` events this process got: a restarted process starts from 0.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const { workspace, Uri } = vscode;
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    let events = 0;
    const folders = () => workspace.workspaceFolders ?? [];
    const render = () => {
        item.text = `seen=${folders()
            .map((folder) => folder.name)
            .join(",")} events=${events}`;
    };
    const command = (name, run) =>
        vscode.commands.registerCommand(`folderUpdateDemo.${name}`, () => {
            run();
            render();
            // A change that failed is taken back without an event.
            setTimeout(render, 500);
        });
    render();
    item.show();
    context.subscriptions.push(
        item,
        workspace.onDidChangeWorkspaceFolders(() => {
            events++;
            render();
        }),
        command("add", () =>
            workspace.updateWorkspaceFolders(folders().length, null, { uri: Uri.joinPath(folders()[0].uri, "../api") }),
        ),
        command("rename", () =>
            workspace.updateWorkspaceFolders(folders().length - 1, 1, { uri: folders().at(-1).uri, name: "Backend" }),
        ),
        command("addRemote", () => workspace.updateWorkspaceFolders(0, 0, { uri: Uri.parse("memfs:/remote") })),
        command("removeFirst", () => workspace.updateWorkspaceFolders(0, 1)),
    );
};
