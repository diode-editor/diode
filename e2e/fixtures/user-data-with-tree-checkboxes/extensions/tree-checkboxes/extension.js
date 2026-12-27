"use strict";

/**
 * Two trees `parent` → `a`, `b`, every row Unchecked: "Cascade" leaves the parents and children to the editor,
 * "Manual" sets `manageCheckboxStateManually`. Each `onDidChangeCheckboxState` is one line of the
 * "Tree Checkboxes" output: `<element>: <state>` in the order the event has them. `a` has a command, which a click
 * on its checkbox must not run.
 */
const vscode = require("vscode");

function item(label, children) {
    const created = new vscode.TreeItem(
        label,
        children === undefined ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Expanded,
    );
    created.checkboxState = vscode.TreeItemCheckboxState.Unchecked;
    created.children = children;
    return created;
}

function register(context, output, id, prefix, manual) {
    const first = item(prefix + "a");
    first.command = { command: "treeCheckboxes.open", title: "Open", arguments: [first] };
    const roots = [item(prefix + "parent", [first, item(prefix + "b")])];
    const view = vscode.window.createTreeView(id, {
        treeDataProvider: {
            getTreeItem: function (element) {
                return element;
            },
            getChildren: function (element) {
                return element === undefined ? roots : element.children;
            },
        },
        manageCheckboxStateManually: manual,
    });
    view.onDidChangeCheckboxState(function (event) {
        const changes = event.items.map(function ([element, state]) {
            return element.label + ": " + state;
        });
        output.appendLine(changes.join(", "));
    });
    context.subscriptions.push(view);
}

exports.activate = function activate(context) {
    const output = vscode.window.createOutputChannel("Tree Checkboxes");
    context.subscriptions.push(
        output,
        vscode.commands.registerCommand("treeCheckboxes.open", function (element) {
            output.appendLine("open " + element.label);
        }),
    );
    register(context, output, "treeCheckboxes.cascade", "", false);
    register(context, output, "treeCheckboxes.manual", "m-", true);
};

exports.deactivate = function deactivate() {};
