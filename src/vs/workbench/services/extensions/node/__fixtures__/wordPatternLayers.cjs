// Several language configurations of one language: which `wordPattern` an extension sees.
const vscode = require("vscode");

const layers = new Map();

function activate(context) {
    const register = (id, run) => context.subscriptions.push(vscode.commands.registerCommand(id, run));
    register("test.layers.at", async (path, line, character) => {
        const document = await vscode.workspace.openTextDocument(path);
        const range = document.getWordRangeAtPosition(new vscode.Position(line, character));
        return range && document.getText(range);
    });
    register("test.layers.set", (name, language, source) => {
        const wordPattern = source === undefined || source === null ? {} : { wordPattern: new RegExp(source) };
        layers.set(name, vscode.languages.setLanguageConfiguration(language, { comments: { lineComment: "//" }, ...wordPattern }));
    });
    register("test.layers.unset", (name) => layers.get(name).dispose());
}

module.exports = { activate };
