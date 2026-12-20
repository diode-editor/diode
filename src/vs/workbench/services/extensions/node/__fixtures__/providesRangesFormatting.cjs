"use strict";

/**
 * Multi-range formatting fixture (#1438): `provideDocumentRangesFormattingEdits` collapses repeated spaces
 * inside every range it gets; the single-range method upper-cases, so a call to it shows in the text.
 * `test.rangesCalls` returns the ranges of each multi-range call.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const calls = [];

    context.subscriptions.push(
        vscode.languages.registerDocumentRangeFormattingEditProvider("plaintext", {
            provideDocumentRangeFormattingEdits(document, range) {
                return [vscode.TextEdit.replace(range, document.getText(range).toUpperCase())];
            },
            provideDocumentRangesFormattingEdits(document, ranges) {
                calls.push(ranges.map((r) => [r.start.line, r.start.character, r.end.line, r.end.character]));
                return ranges.map((range) =>
                    vscode.TextEdit.replace(range, document.getText(range).replace(/ {2,}/g, " ")),
                );
            },
        }),
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("test.rangesCalls", function () {
            return calls;
        }),
    );
};
