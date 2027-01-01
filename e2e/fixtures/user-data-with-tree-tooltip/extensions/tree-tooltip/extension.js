"use strict";

/** A tree of three rows: a string tooltip, a markdown one with an icon and a link, one left to `resolveTreeItem`. */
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
        row("lazy row", undefined),
    ];
    context.subscriptions.push(
        vscode.commands.registerCommand("treeTooltip.hello", function (name) {
            void vscode.window.showInformationMessage("Hello from the " + name);
        }),
    );
    context.subscriptions.push(
        vscode.window.registerTreeDataProvider("treeTooltip.rows", {
            getTreeItem: function (element) {
                return element;
            },
            getChildren: function (element) {
                return element === undefined ? rows : [];
            },
            resolveTreeItem: function (item) {
                item.tooltip = "Resolved tip";
                item.command = { command: "treeTooltip.hello", title: "", arguments: [item.label] };
                return item;
            },
        }),
    );
};

exports.deactivate = function deactivate() {};
