// Non-canonical file uris an extension may build itself: a doubled slash opened before the canonical one, and dot
// segments (`/./`, `/sub/../`). Upstream opens each under `asCanonicalUri`, so all of them are the one document.
const vscode = require("vscode");

function variant(dir, name, kind) {
    const folder = vscode.Uri.file(dir);
    if (kind === "doubled") return folder.with({ path: `${folder.path}//${name}` });
    if (kind === "dot") return folder.with({ path: `${folder.path}/./${name}` });
    return folder.with({ path: `${folder.path}/sub/../${name}` });
}

function activate(context) {
    context.subscriptions.push(
        vscode.commands.registerCommand("test.nonCanonicalEdges.openFirst", async (dir, name, kind) => {
            const odd = await vscode.workspace.openTextDocument(variant(dir, name, kind));
            const canonical = await vscode.workspace.openTextDocument(vscode.Uri.file(`${dir}/${name}`));
            const editor = await vscode.window.showTextDocument(odd);
            return {
                same: odd === canonical,
                uri: odd.uri.toString(),
                shown: editor.document.uri.toString(),
                textDocuments: vscode.workspace.textDocuments
                    .filter((doc) => doc.uri.path.endsWith(`/${name}`))
                    .map((doc) => doc.uri.toString()),
            };
        }),
        vscode.commands.registerCommand("test.nonCanonicalEdges.show", async (dir, name, kind) => {
            const editor = await vscode.window.showTextDocument(variant(dir, name, kind));
            return editor.document.uri.toString();
        }),
    );
}

module.exports = { activate };
