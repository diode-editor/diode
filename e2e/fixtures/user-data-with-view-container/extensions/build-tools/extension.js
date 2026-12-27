"use strict";

/**
 * Activates only by `onView:buildTools.targets` (declared) or the implicit `onView:` of its other views: the
 * container switcher opening "Build Tools" is what starts it. Build History never gets a tree.
 */
const vscode = require("vscode");

function flatTree(labels) {
    return {
        getTreeItem: function (element) {
            return element;
        },
        getChildren: function () {
            return labels.map((label) => new vscode.TreeItem(label));
        },
    };
}

exports.activate = function activate(context) {
    context.subscriptions.push(
        vscode.window.registerTreeDataProvider("buildTools.targets", flatTree(["//app:main", "//lib:greeter"])),
        vscode.window.registerTreeDataProvider("buildTools.cache", flatTree(["cache-entry-1"])),
    );
};

exports.deactivate = function deactivate() {};
