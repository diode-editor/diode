"use strict";

/**
 * Multi-range formatting fixture for edge cases (#1438 tests): `test.rangesMode` switches what
 * `provideDocumentRangesFormattingEdits` does — "collapse" (default) collapses repeated spaces inside
 * every range, "undefined" returns nothing, "throw" throws. `test.rangesCalls` returns the ranges of each call.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const calls = [];
    let mode = "collapse";

    context.subscriptions.push(
        vscode.languages.registerDocumentRangeFormattingEditProvider("plaintext", {
            provideDocumentRangeFormattingEdits(document, range) {
                return [vscode.TextEdit.replace(range, document.getText(range).toUpperCase())];
            },
            provideDocumentRangesFormattingEdits(document, ranges) {
                calls.push(ranges.map((r) => [r.start.line, r.start.character, r.end.line, r.end.character]));
                if (mode === "undefined") return undefined;
                if (mode === "throw") throw new Error("ranges boom");
                return ranges.map((range) =>
                    vscode.TextEdit.replace(range, document.getText(range).replace(/ {2,}/g, " ")),
                );
            },
        }),
        vscode.commands.registerCommand("test.rangesCalls", () => calls),
        vscode.commands.registerCommand("test.rangesMode", (next) => {
            mode = next;
        }),
    );
};
