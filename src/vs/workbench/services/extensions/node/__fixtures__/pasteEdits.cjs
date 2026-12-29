"use strict";

/** `DocumentPasteEditProvider` (#1531): upper-cases a paste; "throw" and "resolve" pick the other paths. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const kind = vscode.DocumentDropOrPasteEditKind.Empty.append("upper");
    const calls = [];
    const DEMO = "application/x-demo";

    context.subscriptions.push(
        vscode.commands.registerCommand("test.paste.calls", function () {
            return calls;
        }),
        vscode.languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                async provideDocumentPasteEdits(document, ranges, dataTransfer, pasteContext) {
                    const text = await dataTransfer.get("Text/Plain").asString();
                    calls.push({
                        text,
                        replaced: ranges.map((r) => document.getText(r)),
                        trigger: pasteContext.triggerKind,
                        only: pasteContext.only?.value,
                    });
                    if (text === "throw") throw new Error("paste provider failed");
                    if (text === "resolve") return [new vscode.DocumentPasteEdit("", "Late", kind)];
                    return [new vscode.DocumentPasteEdit(text.toUpperCase(), "Upper", kind)];
                },
                resolveDocumentPasteEdit(edit) {
                    if (edit.title !== "Late") return edit;
                    edit.insertText = new vscode.SnippetString("late(${1:arg})");
                    edit.additionalEdit = new vscode.WorkspaceEdit();
                    const uri = vscode.window.activeTextEditor.document.uri;
                    edit.additionalEdit.insert(uri, new vscode.Position(1, 0), "import\n");
                    return edit;
                },
            },
            { pasteMimeTypes: ["text/plain"], providedPasteEditKinds: [kind] },
        ),
        // #1532: the item of a copy keeps an object no JSON would.
        vscode.languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                prepareDocumentPaste(document, ranges, dataTransfer) {
                    const copied = ranges.map((r) => document.getText(r));
                    dataTransfer.set(DEMO, new vscode.DataTransferItem({ describe: () => `from ${copied.join()}: ` }));
                },
                async provideDocumentPasteEdits(_document, _ranges, dataTransfer) {
                    const text = await dataTransfer.get("text/plain").asString();
                    const from = dataTransfer.get(DEMO).value.describe();
                    return [new vscode.DocumentPasteEdit(from + text, "From", kind)];
                },
            },
            { copyMimeTypes: [DEMO], pasteMimeTypes: [DEMO], providedPasteEditKinds: [kind] },
        ),
    );
};
