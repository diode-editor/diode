"use strict";

/**
 * A type hint after `const NAME` without a type, with the text edit that writes it, and a parameter name before the argument of `add(`. The labels are invented by
 * this provider: there is no language server in the demo. When the document imports `add` from `./defs`, the part `left`
 * has the location of the parameter there (a definition provider answers at it), and `:` the command `demoInlayHints.hello`.
 */
const PARAMETER = "left";

function parameterLocation(vscode, document) {
    if (!document.getText().includes('from "./defs"')) return undefined;
    const uri = vscode.Uri.joinPath(document.uri, "..", "defs.ts");
    const lines = require("node:fs").readFileSync(uri.fsPath, "utf8").split("\n");
    const line = lines.findIndex((text) => text.includes(`add(${PARAMETER}`));
    const character = lines[line].indexOf(PARAMETER);
    return new vscode.Location(uri, new vscode.Range(line, character, line, character + PARAMETER.length));
}

exports.activate = function activate(context) {
    const vscode = require("vscode");

    context.subscriptions.push(
        vscode.commands.registerCommand("demoInlayHints.hello", (name) =>
            vscode.window.showInformationMessage(`Hello from the hint of ${name}`),
        ),
        vscode.languages.registerDefinitionProvider(
            { language: "typescript" },
            {
                provideDefinition(document, position) {
                    const range = document.getWordRangeAtPosition(position);
                    if (range === undefined || document.getText(range) !== PARAMETER) return undefined;
                    return new vscode.Location(document.uri, range);
                },
            },
        ),
        vscode.languages.registerInlayHintsProvider(
            { language: "typescript" },
            {
                provideInlayHints(document, range) {
                    const text = document.getText();
                    const hints = [];
                    for (const match of text.matchAll(/const (\w+)\b(?!:)/g)) {
                        const position = document.positionAt(match.index + match[0].length);
                        if (!range.contains(position)) continue;
                        const hint = new vscode.InlayHint(position, ": number", vscode.InlayHintKind.Type);
                        hint.paddingLeft = true;
                        hint.textEdits = [vscode.TextEdit.insert(position, ": number")];
                        hints.push(hint);
                    }
                    for (const match of text.matchAll(/(?<!function )add\(/g)) {
                        const position = document.positionAt(match.index + match[0].length);
                        if (!range.contains(position)) continue;
                        const name = new vscode.InlayHintLabelPart(PARAMETER);
                        const colon = new vscode.InlayHintLabelPart(":");
                        name.location = parameterLocation(vscode, document);
                        if (name.location !== undefined) {
                            colon.command = { title: "Hello", command: "demoInlayHints.hello", arguments: [PARAMETER] };
                        }
                        const hint = new vscode.InlayHint(position, [name, colon], vscode.InlayHintKind.Parameter);
                        hint.paddingRight = true;
                        hints.push(hint);
                    }
                    return hints;
                },
            },
        ),
    );
};

exports.deactivate = function deactivate() {};
