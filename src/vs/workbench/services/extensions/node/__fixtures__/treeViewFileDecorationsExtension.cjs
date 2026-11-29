"use strict";

/**
 * Fixture for extensionHost.treeViewFileDecorations.test.ts, built like Maven for Java's Dependencies: rows with a
 * `resourceUri` whose `query` says what to decorate, and a file decoration provider that answers by the query.
 *
 * Rows of `test.decorated`: `dir` (`file:///x`, expanded) holding `a.txt` (`file:///x/a.txt?flag`, description
 * `desc`), then `b.txt` (`file:///x/b.txt`) and `plain` (no `resourceUri`; its id is the uri of `a.txt`).
 *
 *  - the provider answers `?flag` with the letter (`F` at first), `charts.red` and `propagate`, `?other` with `O`;
 *  - `test.decorated.letter(letter)` changes the `?flag` letter and fires `onDidChangeFileDecorations(undefined)`;
 *  - `test.decorated.query(query)` changes the query of `a.txt` and refreshes its row;
 *  - `test.decorated.asked()` returns the uris the provider was asked about.
 */
const vscode = require("vscode");

exports.activate = function activate(context) {
    const a = { label: "a.txt", query: "flag" };
    const dir = { label: "dir", children: [a] };
    const b = { label: "b.txt" };
    const plain = { label: "plain" };
    const changed = new vscode.EventEmitter();
    const view = vscode.window.createTreeView("test.decorated", {
        treeDataProvider: {
            onDidChangeTreeData: changed.event,
            getTreeItem: function (element) {
                if (element === dir) {
                    const item = new vscode.TreeItem("dir", vscode.TreeItemCollapsibleState.Expanded);
                    item.resourceUri = vscode.Uri.parse("file:///x");
                    return item;
                }
                if (element === plain) {
                    const item = new vscode.TreeItem("plain");
                    item.id = "file:///x/a.txt?flag";
                    return item;
                }
                const item = new vscode.TreeItem(element.label);
                item.resourceUri = vscode.Uri.file("/x/" + element.label).with({ query: element.query ?? "" });
                if (element === a) item.description = "desc";
                item.contextValue = "file";
                return item;
            },
            getChildren: function (element) {
                return element === undefined ? [dir, b, plain] : element.children;
            },
        },
    });

    const asked = [];
    let letter = "F";
    const decorationsChanged = new vscode.EventEmitter();
    const provider = {
        onDidChangeFileDecorations: decorationsChanged.event,
        provideFileDecoration: function (uri) {
            asked.push(uri.toString());
            if (uri.query === "flag") {
                const decoration = new vscode.FileDecoration(letter, "flagged", new vscode.ThemeColor("charts.red"));
                decoration.propagate = true;
                return decoration;
            }
            if (uri.query === "other") return new vscode.FileDecoration("O", "other");
            return undefined;
        },
    };

    context.subscriptions.push(
        view,
        vscode.window.registerFileDecorationProvider(provider),
        vscode.commands.registerCommand("test.decorated.letter", function (next) {
            letter = next;
            decorationsChanged.fire(undefined);
        }),
        vscode.commands.registerCommand("test.decorated.query", function (query) {
            a.query = query;
            changed.fire(a);
        }),
        vscode.commands.registerCommand("test.decorated.asked", function () {
            return asked;
        }),
    );
};
