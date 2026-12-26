"use strict";

exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.languages.registerCompletionItemProvider("plaintext", {
            provideCompletionItems: () => [new vscode.CompletionItem("console"), new vscode.CompletionItem("constant")],
        }),
        // Answers only about the selected `console`; without the popup it has nothing to say.
        vscode.languages.registerInlineCompletionItemProvider("plaintext", {
            provideInlineCompletionItems: (document, position, inlineContext) => {
                const selected = inlineContext.selectedCompletionInfo;
                if (selected === undefined || selected.text !== "console") return [];
                return [new vscode.InlineCompletionItem('console.log("hi")', selected.range)];
            },
        }),
    );
};

exports.deactivate = function deactivate() {};
