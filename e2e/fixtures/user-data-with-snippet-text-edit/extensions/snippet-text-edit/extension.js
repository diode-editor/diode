"use strict";

const vscode = require("vscode");

exports.activate = function activate(context) {
    context.subscriptions.push(
        // A SnippetTextEdit through workspace.applyEdit (#1291), the way a quick fix of a language server sends one.
        vscode.commands.registerTextEditorCommand("snippetTextEditDemo.call", (editor) => {
            const end = editor.document.lineAt(0).range.end;
            const edit = new vscode.WorkspaceEdit();
            edit.set(editor.document.uri, [
                vscode.SnippetTextEdit.insert(end, new vscode.SnippetString("(${1:first}, ${2:second})$0")),
            ]);
            return vscode.workspace.applyEdit(edit);
        }),
    );
};
