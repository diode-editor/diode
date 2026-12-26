"use strict";

/**
 * Fixture for extensionHost.inlineCompletionCommandEdits.test.ts: the command of the accepted item inserts `!` at
 * `activeTextEditor.selection`, the usual "next step" of an extension. `inlineEdits.report` answers the caret each run
 * has seen and the lines the provider was asked for.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const carets = [];
    const asked = [];

    context.subscriptions.push(
        vscode.commands.registerCommand("inlineEdits.accepted", async () => {
            const editor = vscode.window.activeTextEditor;
            const { line, character } = editor.selection.active;
            carets.push([line, character]);
            await editor.edit((builder) => {
                builder.insert(editor.selection.active, "!");
            });
        }),
        vscode.commands.registerCommand("inlineEdits.report", () => ({ carets, asked })),
        vscode.languages.registerInlineCompletionItemProvider("*", {
            provideInlineCompletionItems: (document, position) => {
                const text = document.lineAt(position.line).text;
                asked.push(text);
                const command = { command: "inlineEdits.accepted", title: "" };
                if (text === "he") return [new vscode.InlineCompletionItem("llo()", undefined, command)];
                if (text === "sn") {
                    const template = new vscode.SnippetString("ip(${1:x})");
                    return [new vscode.InlineCompletionItem(template, undefined, command)];
                }
                return [];
            },
        }),
    );
};
