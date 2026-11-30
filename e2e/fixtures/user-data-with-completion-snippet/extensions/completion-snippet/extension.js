"use strict";

const vscode = require("vscode");

/** A snippet item over the word at `position`. */
function snippetItem(document, position, label, template) {
    const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Snippet);
    item.insertText = new vscode.SnippetString(template);
    const range = document.getWordRangeAtPosition(position);
    if (range !== undefined) item.range = range;
    return item;
}

exports.activate = function activate(context) {
    context.subscriptions.push(
        vscode.languages.registerCompletionItemProvider("plaintext", {
            provideCompletionItems(document, position) {
                const loop = snippetItem(document, position, "forloop", "for (${1:i} = 0; $1 < ${2:n}; $1++) {\n\t$0\n}");
                // An auto-import: one Ctrl+Z takes it back together with the snippet.
                loop.additionalTextEdits = [vscode.TextEdit.insert(new vscode.Position(0, 0), "// import loops\n")];
                return [
                    loop,
                    // Accepted in a tab stop of `log`, `pair` nests into its session.
                    snippetItem(document, position, "log", "console.log(${1:value}, ${2:label});$0"),
                    snippetItem(document, position, "pair", "[${1:left}, ${2:right}]"),
                ];
            },
        }),
    );
};
