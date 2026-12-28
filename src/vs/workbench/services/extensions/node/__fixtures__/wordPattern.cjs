// The word of a language as an extension sees it, through the real RPC.
const vscode = require("vscode");

let layer;

function activate(context) {
    const register = (id, run) => context.subscriptions.push(vscode.commands.registerCommand(id, run));
    /** The word right in `activate()`: the definitions of the loaded languages are already here. */
    const wordAt = (document, line, character) => {
        const range = document.getWordRangeAtPosition(new vscode.Position(line, character));
        return range && document.getText(range);
    };
    const active = vscode.window.activeTextEditor;
    const atActivation = active && wordAt(active.document, 0, 6);

    register("test.word.atActivation", () => atActivation);
    register("test.word.at", async (path, line, character) =>
        wordAt(await vscode.workspace.openTextDocument(path), line, character),
    );
    register("test.word.set", (language, source) => {
        layer = vscode.languages.setLanguageConfiguration(language, { wordPattern: new RegExp(source) });
    });
    register("test.word.unset", () => layer.dispose());
}

module.exports = { activate };
