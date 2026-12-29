"use strict";

const vscode = require("vscode");

const COPIED_FROM = "application/x-demo";

exports.activate = function activate(context) {
    const kind = vscode.DocumentDropOrPasteEditKind.Empty.append("upper");
    context.subscriptions.push(
        vscode.languages.registerDocumentPasteEditProvider(
            { language: "plaintext" },
            {
                async provideDocumentPasteEdits(_document, _ranges, dataTransfer) {
                    const text = await dataTransfer.get("text/plain").asString();
                    if (text.startsWith("fail")) throw new Error("the paste provider failed");
                    return [new vscode.DocumentPasteEdit(text.toUpperCase(), "Upper", kind)];
                },
            },
            { pasteMimeTypes: ["text/plain"], providedPasteEditKinds: [kind] },
        ),
        vscode.languages.registerDocumentPasteEditProvider(
            { language: "typescript" },
            {
                prepareDocumentPaste(document, _ranges, dataTransfer) {
                    const from = vscode.workspace.asRelativePath(document.uri);
                    dataTransfer.set(COPIED_FROM, new vscode.DataTransferItem({ from }));
                },
                async provideDocumentPasteEdits(_document, _ranges, dataTransfer) {
                    const text = await dataTransfer.get("text/plain").asString();
                    const { from } = dataTransfer.get(COPIED_FROM).value;
                    return [new vscode.DocumentPasteEdit(`// from ${from}\n${text}`, "With its source", kind)];
                },
            },
            { copyMimeTypes: [COPIED_FROM], pasteMimeTypes: [COPIED_FROM], providedPasteEditKinds: [kind] },
        ),
    );
    // For the scenario: only from now on a paste reaches the provider.
    vscode.window.setStatusBarMessage("paste provider ready");
};
