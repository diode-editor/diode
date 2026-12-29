"use strict";

/** A tree of two rows: a string tooltip and a markdown one with an icon and a link. */
const vscode = require("vscode");

function row(label, tooltip) {
    const item = new vscode.TreeItem(label);
    item.tooltip = tooltip;
    return item;
}

exports.activate = function activate(context) {
    const rows = [
        row("string row", "Plain tip"),
        row("markdown row", new vscode.MarkdownString("**Bold** $(check) [docs](https://example.com)", true)),
    ];
    context.subscriptions.push(
        vscode.window.registerTreeDataProvider("treeTooltip.rows", {
            getTreeItem: function (element) {
                return element;
            },
            getChildren: function (element) {
                return element === undefined ? rows : [];
            },
        }),
    );
};

exports.deactivate = function deactivate() {};
