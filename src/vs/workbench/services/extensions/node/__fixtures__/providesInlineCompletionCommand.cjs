"use strict";

/**
 * Fixture for extensionHost.inlineCompletionCommand.test.ts: the item's command gets an object that does not survive
 * the wire. `inlineCommand.runs` answers what the runs have seen.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const marker = { id: 42, self: null };
    marker.self = marker;
    const runs = [];

    context.subscriptions.push(
        vscode.commands.registerCommand("inlineCommand.accepted", (argument) => {
            runs.push({ same: argument === marker, text: vscode.window.activeTextEditor.document.getText() });
        }),
        vscode.commands.registerCommand("inlineCommand.runs", () => runs),
        vscode.languages.registerInlineCompletionItemProvider("typescript", {
            provideInlineCompletionItems: (_document, position) => [
                new vscode.InlineCompletionItem("hello()", new vscode.Range(position.with({ character: 0 }), position), {
                    command: "inlineCommand.accepted",
                    title: "",
                    arguments: [marker],
                }),
                new vscode.InlineCompletionItem("help()", undefined, { command: "inlineCommand.missing", title: "" }),
            ],
        }),
    );
};
