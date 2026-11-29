"use strict";

const vscode = require("vscode");

// A word starting with "lo" is offered `log(msg, level)` as a snippet, wherever it is typed: in a snippet's tab stop
// too, where `editor.inlineSuggest.suppressInSnippetMode` keeps it hidden.
exports.activate = function activate(context) {
    context.subscriptions.push(
        vscode.languages.registerInlineCompletionItemProvider("plaintext", {
            provideInlineCompletionItems(document, position) {
                const range = document.getWordRangeAtPosition(position);
                if (range === undefined || !document.getText(range).startsWith("lo")) return [];
                const snippet = new vscode.SnippetString("log(${1:msg}, ${2:level})$0");
                return [new vscode.InlineCompletionItem(snippet, range)];
            },
        }),
    );
};
