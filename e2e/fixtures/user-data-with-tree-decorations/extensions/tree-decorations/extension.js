"use strict";

/**
 * Like Maven for Java's Dependencies: every row has a `resourceUri`, and its `query` says what it is. A pull-only
 * provider (no `onDidChangeFileDecorations`) answers `?hasConflict` with a yellow `C` that propagates to the folder
 * and `?isDuplicate` with a dimmed `D`; `?ok` rows get nothing. `a.ts` in the Explorer is an `M`, modified by demo.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    // Short labels: the sidebar is narrow, and the description is the first to go.
    const root = { label: "httpclient", path: "/deps/httpclient" };
    const rows = [
        { label: "codec:1.11", query: "hasConflict", description: "omitted" },
        { label: "core:4.4", query: "isDuplicate" },
        { label: "logging:1.2", query: "ok" },
    ];
    const conflict = new vscode.FileDecoration("C", "conflict", new vscode.ThemeColor("list.warningForeground"));
    conflict.propagate = true;
    const duplicate = new vscode.FileDecoration("D", "duplicate", new vscode.ThemeColor("list.deemphasizedForeground"));
    const modified = new vscode.FileDecoration("M", "Modified by demo");
    modified.propagate = true;
    context.subscriptions.push(
        vscode.window.registerFileDecorationProvider({
            provideFileDecoration: function (uri) {
                if (uri.query === "hasConflict") return conflict;
                if (uri.query === "isDuplicate") return duplicate;
                return uri.path.endsWith("/src/a.ts") ? modified : undefined;
            },
        }),
        vscode.window.createTreeView("treeDecorations.dependencies", {
            treeDataProvider: {
                getTreeItem: function (element) {
                    if (element === root) {
                        const item = new vscode.TreeItem(root.label, vscode.TreeItemCollapsibleState.Expanded);
                        item.resourceUri = vscode.Uri.file(root.path);
                        return item;
                    }
                    const item = new vscode.TreeItem(element.label);
                    item.resourceUri = vscode.Uri.file(root.path + "/" + element.label).with({ query: element.query });
                    item.description = element.description;
                    return item;
                },
                getChildren: function (element) {
                    if (element === undefined) return [root];
                    return element === root ? rows : [];
                },
            },
        }),
    );
};
