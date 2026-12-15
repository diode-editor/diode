"use strict";

/**
 * The shape of js-debug's "Debug URL" links: the provider finds its matches in `context.line` and keeps its own
 * fields on the link object; `handleTerminalLink` gets that very object back on Ctrl+click.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.text = "links:ready";
    status.show();
    context.subscriptions.push(status);

    context.subscriptions.push(
        vscode.window.registerTerminalLinkProvider({
            provideTerminalLinks(linkContext) {
                return [...linkContext.line.matchAll(/TICKET-\d+/g)].map((match) => {
                    const link = new vscode.TerminalLink(match.index, match[0].length, "Open ticket");
                    link.ticket = match[0];
                    return link;
                });
            },
            handleTerminalLink(link) {
                void vscode.window.showInformationMessage(`Opened ${link.ticket}`);
            },
        }),
    );
};

exports.deactivate = function deactivate() {};
