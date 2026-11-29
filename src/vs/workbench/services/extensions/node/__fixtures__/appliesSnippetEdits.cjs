"use strict";

/**
 * `SnippetTextEdit` in a `WorkspaceEdit` (#1291): through `workspace.applyEdit` and through a quick fix. The edit
 * for the active editor's file is a snippet session there; any other file gets the text.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    context.subscriptions.push(
        vscode.commands.registerCommand("test.snippetEdit.apply", function (otherPath) {
            const document = vscode.window.activeTextEditor.document;
            const edit = new vscode.WorkspaceEdit();
            edit.set(document.uri, [
                new vscode.SnippetTextEdit(new vscode.Range(0, 0, 0, 0), new vscode.SnippetString("${1:foo}${2:bar}")),
            ]);
            edit.set(vscode.Uri.file(otherPath), [
                new vscode.SnippetTextEdit(new vscode.Range(0, 0, 0, 0), new vscode.SnippetString("<${1:x}>$0")),
            ]);
            return vscode.workspace.applyEdit(edit);
        }),
        vscode.commands.registerCommand("test.snippetEdit.lines", function (keepWhitespace) {
            const document = vscode.window.activeTextEditor.document;
            const snippet = new vscode.SnippetTextEdit(
                new vscode.Range(1, 3, 1, 3),
                new vscode.SnippetString("This is line 2\n  This is line 3"),
            );
            snippet.keepWhitespace = keepWhitespace;
            const edit = new vscode.WorkspaceEdit();
            edit.set(document.uri, [snippet]);
            return vscode.workspace.applyEdit(edit);
        }),
        vscode.commands.registerCommand("test.snippetEdit.selections", function () {
            return vscode.window.activeTextEditor.selections.map(function (selection) {
                return [selection.anchor.line, selection.anchor.character, selection.active.line, selection.active.character];
            });
        }),
        vscode.languages.registerCodeActionsProvider("plaintext", {
            provideCodeActions(document) {
                const wrap = new vscode.CodeAction("Wrap in a call", vscode.CodeActionKind.QuickFix);
                wrap.edit = new vscode.WorkspaceEdit();
                wrap.edit.set(document.uri, [
                    new vscode.SnippetTextEdit(new vscode.Range(0, 0, 0, 0), new vscode.SnippetString("call(${1:arg})$0")),
                ]);
                return [wrap];
            },
        }),
    );
};
