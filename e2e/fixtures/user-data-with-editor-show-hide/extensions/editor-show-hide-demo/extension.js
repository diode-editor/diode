"use strict";

const vscode = require("vscode");

/** Keeps `window.activeTextEditor` and calls the deprecated `show()`/`hide()` on that object later. */
exports.activate = function activate(context) {
    let kept;
    context.subscriptions.push(
        vscode.commands.registerCommand("editorShowHideDemo.keep", function () {
            kept = vscode.window.activeTextEditor;
        }),
        vscode.commands.registerCommand("editorShowHideDemo.show", function () {
            kept.show();
        }),
        vscode.commands.registerCommand("editorShowHideDemo.hide", function () {
            kept.hide();
        }),
    );
};
