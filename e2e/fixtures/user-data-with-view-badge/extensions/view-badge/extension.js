"use strict";

/** Two sidebar views and one in the panel; "Set Badges" gives them 3, 4 and 1200, "Clear Badges" takes them away. */
const vscode = require("vscode");

function createView(context, id, labels) {
    const view = vscode.window.createTreeView(id, {
        treeDataProvider: {
            getTreeItem: function (element) {
                return element;
            },
            getChildren: function () {
                return labels.map((label) => new vscode.TreeItem(label));
            },
        },
    });
    context.subscriptions.push(view);
    return view;
}

exports.activate = function activate(context) {
    const items = createView(context, "demo.items", ["first item"]);
    const reviews = createView(context, "demo.reviews", ["first review"]);
    const runs = createView(context, "demo.runs", ["first run"]);
    context.subscriptions.push(
        vscode.commands.registerCommand("demo.setBadges", function () {
            items.badge = { value: 3, tooltip: "3 items" };
            reviews.badge = { value: 4, tooltip: "4 reviews" };
            runs.badge = { value: 1200, tooltip: "1200 runs" };
        }),
        vscode.commands.registerCommand("demo.clearBadges", function () {
            items.badge = undefined;
            reviews.badge = undefined;
            runs.badge = undefined;
        }),
    );
};

exports.deactivate = function deactivate() {};
