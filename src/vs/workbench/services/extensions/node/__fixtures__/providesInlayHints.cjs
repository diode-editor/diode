"use strict";

/**
 * Fixture for extensionHost.inlayHints.test.ts. `const NAME = ` gets a type hint after the name; a document with
 * `THROW` gets an exception. `providesInlayHints.refresh` changes the label and fires `onDidChangeInlayHints`,
 * `providesInlayHints.unregister` disposes the registration. A second provider marks every `f(` with its own hint,
 * so its answer is on the frame whatever the first one does. The `count` part of that hint has a location and a command
 * with real objects as arguments (`providesInlayHints.runs` tells what it received); its resolve answers a new object
 * with a tooltip, text edits and another command argument.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    let typeLabel = ": number";
    const changed = new vscode.EventEmitter();
    const marker = { notJson: new Map() };
    const runs = [];

    function countLabel(uri, position, stage) {
        const count = new vscode.InlayHintLabelPart("count");
        count.location = new vscode.Location(uri, new vscode.Range(0, 0, 0, 5));
        count.command = { title: "Accept", command: "providesInlayHints.run", arguments: [stage, position, marker] };
        return [count, new vscode.InlayHintLabelPart(":")];
    }

    const registration = vscode.languages.registerInlayHintsProvider(
        { language: "typescript" },
        {
            onDidChangeInlayHints: changed.event,
            provideInlayHints: function (document, range) {
                const text = document.getText();
                if (text.includes("THROW")) throw new Error("hints exploded");
                const hints = [];
                const re = /const (\w+)/g;
                let match;
                while ((match = re.exec(text)) !== null) {
                    const position = document.positionAt(match.index + match[0].length);
                    if (!range.contains(position)) continue;
                    const hint = new vscode.InlayHint(position, typeLabel, vscode.InlayHintKind.Type);
                    hint.paddingLeft = true;
                    hints.push(hint);
                }
                return hints;
            },
        },
    );
    const second = vscode.languages.registerInlayHintsProvider(
        { language: "typescript" },
        {
            resolveInlayHint: function (hint) {
                const uri = hint.label[0].location.uri;
                const label = countLabel(uri, hint.position, "resolved");
                const resolved = new vscode.InlayHint(hint.position, label, hint.kind);
                resolved.tooltip = new vscode.MarkdownString("the **count**");
                resolved.textEdits = [vscode.TextEdit.insert(hint.position, "/* count */ ")];
                return resolved;
            },
            provideInlayHints: function (document) {
                const hints = [];
                const text = document.getText();
                const re = /f\(/g;
                let match;
                while ((match = re.exec(text)) !== null) {
                    const position = document.positionAt(match.index + match[0].length);
                    const hint = new vscode.InlayHint(
                        position,
                        countLabel(document.uri, position, "provided"),
                        vscode.InlayHintKind.Parameter,
                    );
                    hint.paddingRight = true;
                    hints.push(hint);
                }
                return hints;
            },
        },
    );
    context.subscriptions.push(
        registration,
        second,
        vscode.commands.registerCommand("providesInlayHints.run", function (stage, position, opaque) {
            runs.push({ stage, isPosition: position instanceof vscode.Position, isMarker: opaque === marker });
        }),
        vscode.commands.registerCommand("providesInlayHints.runs", function () {
            return runs;
        }),
        vscode.commands.registerCommand("providesInlayHints.refresh", function () {
            typeLabel = ": string";
            changed.fire();
        }),
        vscode.commands.registerCommand("providesInlayHints.unregister", function () {
            registration.dispose();
            second.dispose();
        }),
    );
};
