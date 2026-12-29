"use strict";

const vscode = require("vscode");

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
    );
    // For the scenario: only from now on a paste reaches the provider.
    vscode.window.setStatusBarMessage("paste provider ready");
};
