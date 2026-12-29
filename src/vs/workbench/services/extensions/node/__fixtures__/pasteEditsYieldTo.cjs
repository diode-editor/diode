"use strict";

/** `DocumentPasteEdit.yieldTo` (#1531): the pasted text names the kind the edit yields to. */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const { Empty, Text } = vscode.DocumentDropOrPasteEditKind;
    const kind = Empty.append("special");
    const yieldTo = { text: Text, plain: Text.append("plain"), absent: Empty.append("absent") };

    context.subscriptions.push(
        vscode.languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                async provideDocumentPasteEdits(_document, _ranges, dataTransfer) {
                    const text = await dataTransfer.get("text/plain").asString();
                    const edit = new vscode.DocumentPasteEdit(`special(${text})`, "Special", kind);
                    edit.yieldTo = [yieldTo[text]];
                    return [edit];
                },
            },
            { pasteMimeTypes: ["text/plain"], providedPasteEditKinds: [kind] },
        ),
    );
};
