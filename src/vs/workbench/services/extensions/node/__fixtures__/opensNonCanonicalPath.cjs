// A file uri with a doubled slash, the way alefragnani.Bookmarks builds a bookmark's uri:
// `workspaceFolder.uri.with({ path: `${folder}/` + `/${relative}` })`.
const vscode = require("vscode");

function activate(context) {
    const doubled = (dir, name) => {
        const folder = vscode.Uri.file(dir);
        return folder.with({ path: `${folder.path}//${name}` });
    };
    context.subscriptions.push(
        vscode.commands.registerCommand("test.nonCanonicalPath.reopen", async (dir, name) => {
            const canonical = await vscode.workspace.openTextDocument(vscode.Uri.file(`${dir}/${name}`));
            const reopened = await vscode.workspace.openTextDocument(doubled(dir, name));
            const editor = await vscode.window.showTextDocument(reopened);
            return {
                same: reopened === canonical,
                uri: reopened.uri.toString(),
                shown: editor.document.uri.toString(),
            };
        }),
        vscode.commands.registerCommand("test.nonCanonicalPath.showUri", async (dir, name) => {
            const editor = await vscode.window.showTextDocument(doubled(dir, name));
            return editor.document.uri.toString();
        }),
        vscode.commands.registerCommand("test.nonCanonicalPath.open", async (dir, name) => {
            await vscode.commands.executeCommand("vscode.open", doubled(dir, name));
        }),
    );
}

module.exports = { activate };
