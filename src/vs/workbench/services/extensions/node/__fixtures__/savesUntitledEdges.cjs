// Saving untitled documents from an extension: saveAll / workspace.save / TextDocument.save, with what the extension observes.
const vscode = require("vscode");

function activate(context) {
    const register = (id, run) => context.subscriptions.push(vscode.commands.registerCommand(id, run));

    register("test.untitledEdges.saveAll", async (includeUntitled) => vscode.workspace.saveAll(includeUntitled));

    register("test.untitledEdges.saveActive", async () => {
        const saved = [];
        const opened = [];
        const subscriptions = [
            vscode.workspace.onDidSaveTextDocument((doc) => saved.push(doc.uri.toString())),
            vscode.workspace.onDidOpenTextDocument((doc) => opened.push(doc.uri.toString())),
        ];
        const doc = vscode.window.activeTextEditor.document;
        const result = await doc.save();
        subscriptions.forEach((s) => s.dispose());
        return {
            result,
            saved,
            opened,
            isClosed: doc.isClosed,
            active: vscode.window.activeTextEditor?.document.uri.toString() ?? null,
        };
    });

    register("test.untitledEdges.workspaceSaveActive", async (target) => {
        const uri = target ? vscode.Uri.parse(target) : vscode.window.activeTextEditor.document.uri;
        const result = await vscode.workspace.save(uri);
        return {
            result: result === undefined ? null : result.toString(),
            active: vscode.window.activeTextEditor?.document.uri.toString() ?? null,
        };
    });

    register("test.untitledEdges.openAssociated", async (target, text) => {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target).with({ scheme: "untitled" }));
        const editor = await vscode.window.showTextDocument(doc);
        await editor.edit((builder) => builder.insert(new vscode.Position(0, 0), text));
        return doc.uri.toString();
    });
}

module.exports = { activate };
