"use strict";

/**
 * Like the bazel-java fork: the node class `extends vscode.TreeItem` at module top level, `activate()` registers
 * the tree FIRST. The Run Targets section in Explorer shows packages with their targets; a target's command
 * shows a toast, and `Tree Outline: Add Target` changes the data and fires `onDidChangeTreeData`. The
 * `view/item/context` commands (a row's menu, the inline Edit on targets) write the row they got to the
 * "Tree Outline" output: `same` means the very `Node` the provider returned. `Tree Outline: Reveal Server`
 * selects the "server" row with `reveal(…, { focus: false })`. `Tree Outline: Find Targets` marks "er" in the
 * labels with `TreeItemLabel.highlights`, like a search tree.
 */
const vscode = require("vscode");

class Node extends vscode.TreeItem {
    constructor(label, children) {
        super(
            label,
            children === undefined ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Expanded,
        );
        this.children = children;
        for (const child of children ?? []) child.parent = this;
        if (children === undefined) {
            this.iconPath = new vscode.ThemeIcon("play");
            this.contextValue = "runTarget";
            this.command = { command: "treeOutline.run", title: "Run", arguments: [this] };
        } else {
            this.iconPath = new vscode.ThemeIcon("package");
            this.contextValue = "package";
            this.description = children.length + " targets";
        }
    }
}

/** `label` is a `TreeItemLabel` once "Find Targets" has marked it. */
function nameOf(node) {
    return typeof node.label === "string" ? node.label : node.label.label;
}

exports.activate = function activate(context) {
    const app = new Node("//app", [new Node("main"), new Node("server")]);
    const lib = new Node("//lib", [new Node("greeter")]);
    lib.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    const roots = [app, lib];
    const changed = new vscode.EventEmitter();

    const view = vscode.window.createTreeView("treeOutline.targets", {
        treeDataProvider: {
            onDidChangeTreeData: changed.event,
            getTreeItem: function (element) {
                return element;
            },
            getChildren: function (element) {
                return element === undefined ? roots : element.children;
            },
            getParent: function (element) {
                return element.parent;
            },
        },
        showCollapseAll: true,
    });
    context.subscriptions.push(view);

    const output = vscode.window.createOutputChannel("Tree Outline");
    const report = function (action) {
        return function (node, selection) {
            const name = function (n) {
                return nameOf(n) + (n instanceof Node ? " (same)" : " (copy)");
            };
            const others = selection === undefined ? "" : " with " + selection.map(name).join(", ");
            output.appendLine(action + ": " + name(node) + others);
            output.show(true);
        };
    };

    context.subscriptions.push(
        output,
        vscode.commands.registerCommand("treeOutline.inspect", report("inspect")),
        vscode.commands.registerCommand("treeOutline.build", report("build")),
        vscode.commands.registerCommand("treeOutline.copyName", report("copy")),
        vscode.commands.registerCommand("treeOutline.edit", report("edit")),
        vscode.commands.registerCommand("treeOutline.run", function (target) {
            vscode.window.showInformationMessage("Running " + nameOf(target));
        }),
        // Like Todo Tree's `autoReveal`: the row is selected while the keyboard stays where the user is.
        vscode.commands.registerCommand("treeOutline.revealServer", function () {
            return view.reveal(app.children[1], { select: true, focus: false });
        }),
        vscode.commands.registerCommand("treeOutline.findTargets", function () {
            for (const target of [...app.children, ...lib.children]) {
                const label = nameOf(target);
                const start = label.indexOf("er");
                if (start >= 0) target.label = { label, highlights: [[start, start + 2]] };
            }
            changed.fire();
        }),
        vscode.commands.registerCommand("treeOutline.addTarget", function () {
            roots.push(new Node("//tools", [new Node("lint")]));
            changed.fire();
        }),
    );
};

exports.deactivate = function deactivate() {};
