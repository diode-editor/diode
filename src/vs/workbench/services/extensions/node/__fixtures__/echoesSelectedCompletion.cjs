"use strict";

const vscode = require("vscode");

/** Answers with the `selectedCompletionInfo` it was asked with. */
exports.activate = function activate(context) {
    context.subscriptions.push(
        vscode.languages.registerInlineCompletionItemProvider("typescript", {
            provideInlineCompletionItems: (_document, _position, { selectedCompletionInfo: selected }) =>
                selected === undefined
                    ? [new vscode.InlineCompletionItem("nothing selected")]
                    : [new vscode.InlineCompletionItem(`${selected.text}!`, selected.range)],
        }),
    );
};
