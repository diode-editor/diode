"use strict";

/**
 * Fixture for extensionHost.legacyStreamResumeShim.test.ts. Registers command `test.legacyUnzip.run`: inflates
 * through an fd-slicer-like stream, the way `fwcd.kotlin` unpacks its language server with bundled
 * `extract-zip@2`, and answers `"done"` or `"hang"`. Without the shim in the extension host it hangs on Node 26 (#1376).
 */
const { runLegacyInflate } = require("../../../../../base/node/__fixtures__/legacyFdSlicerInflate.cjs");

exports.activate = function activate(context) {
    const vscode = require("vscode");
    context.subscriptions.push(
        vscode.commands.registerCommand("test.legacyUnzip.run", function () {
            return runLegacyInflate(5000);
        }),
    );
};
