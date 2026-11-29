"use strict";

const vscode = require("vscode");

exports.activate = function activate(context) {
    context.subscriptions.push(
        vscode.languages.registerCompletionItemProvider("plaintext", {
            provideCompletionItems(document, position) {
                const loop = new vscode.CompletionItem("forloop", vscode.CompletionItemKind.Snippet);
                loop.insertText = new vscode.SnippetString("for (${1:i} = 0; $1 < ${2:n}; $1++) {\n\t$0\n}");
                const range = document.getWordRangeAtPosition(position);
                if (range !== undefined) loop.range = range;
                // An auto-import: one Ctrl+Z takes it back together with the snippet.
                loop.additionalTextEdits = [vscode.TextEdit.insert(new vscode.Position(0, 0), "// import loops\n")];
                return [loop];
            },
        }),
    );
};
