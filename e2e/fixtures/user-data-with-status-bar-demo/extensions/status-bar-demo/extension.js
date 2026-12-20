"use strict";

/** Command titles live in package.json: without `contributes.commands` a runtime registration is invisible in the command palette. */
exports.activate = function activate(context) {
    const vscode = require("vscode");

    const demo = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    demo.name = "Status Bar Demo";
    demo.text = "Demo";
    demo.command = "statusBarDemo.click";
    demo.show();

    let clicks = 0;
    /** The item made by the Create Hidden command (created but not shown). */
    let hidden = null;

    const register = (id, handler) => {
        context.subscriptions.push(vscode.commands.registerCommand(id, handler));
    };

    register("statusBarDemo.click", () => {
        clicks += 1;
        demo.text = "Demo · clicked " + clicks;
    });
    register("statusBarDemo.setText", () => {
        demo.text = "Demo 42";
    });
    register("statusBarDemo.setTooltip", () => {
        demo.tooltip = "Demo extension tooltip";
    });
    // Several lines, an icon, a separator and a link: the popup draws the icon and strips the markup.
    register("statusBarDemo.setMarkdownTooltip", () => {
        const tooltip = new vscode.MarkdownString("$(check) **Demo** markdown tooltip\n\n", true);
        tooltip.appendMarkdown("Second line with a [link](https://example.com)\n\n---\n\nClick to count");
        demo.tooltip = tooltip;
    });
    // A trusted link to a command: the mouse moves onto the popup and clicks it.
    register("statusBarDemo.setLinkTooltip", () => {
        const tooltip = new vscode.MarkdownString("[Run](command:statusBarDemo.linkRun) · [Docs](https://example.com)");
        tooltip.isTrusted = true;
        demo.tooltip = tooltip;
    });
    register("statusBarDemo.linkRun", () => {
        demo.text = "Demo · link ran";
    });
    // The rightmost item, so its popup has to move left to stay on screen.
    register("statusBarDemo.createEdge", () => {
        const edge = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -1000);
        edge.name = "Status Bar Demo Edge";
        edge.text = "Edge";
        edge.tooltip = "Edge item tooltip that is wider than the item";
        edge.show();
        context.subscriptions.push(edge);
    });
    // Hides the most recently created item: `Hidden Demo` if it exists, otherwise
    // `Demo` itself. This way the command always applies to the item in question.
    register("statusBarDemo.hide", () => {
        if (hidden !== null) hidden.hide();
        else demo.hide();
    });
    register("statusBarDemo.createHidden", () => {
        if (hidden !== null) hidden.dispose();
        hidden = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
        hidden.name = "Status Bar Demo Hidden";
        hidden.text = "Hidden Demo";
        // show() is deliberately NOT called: the item exists but is not in the bar.
    });
    register("statusBarDemo.showHidden", () => {
        if (hidden === null) return;
        hidden.show();
    });
    register("statusBarDemo.dispose", () => {
        demo.dispose();
    });
    register("statusBarDemo.createLeftPair", () => {
        const high = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
        high.name = "Status Bar Demo L-high";
        high.text = "L-high";
        high.show();
        const low = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
        low.name = "Status Bar Demo L-low";
        low.text = "L-low";
        low.show();
        context.subscriptions.push(high, low);
    });
    register("statusBarDemo.createNoPriority", () => {
        const plain = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
        plain.name = "Status Bar Demo L-none";
        plain.text = "L-none";
        plain.show();
        context.subscriptions.push(plain);
    });
    register("statusBarDemo.iconText", () => {
        demo.text = "$(check) Demo";
    });
    register("statusBarDemo.iconOnly", () => {
        demo.text = "$(sync~spin)";
    });
    register("statusBarDemo.longText", () => {
        demo.text = "Long ".repeat(40).trim();
    });
    /** The item made by the background commands: a language server reporting its state, clickable. */
    let lsp = null;
    const lspItem = () => {
        if (lsp === null) {
            lsp = vscode.window.createStatusBarItem("lsp", vscode.StatusBarAlignment.Left, 50);
            lsp.name = "Status Bar Demo LSP";
            lsp.command = "statusBarDemo.click";
            lsp.show();
            context.subscriptions.push(lsp);
        }
        return lsp;
    };
    register("statusBarDemo.errorBackground", () => {
        const item = lspItem();
        item.text = "$(error) LSP down";
        item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
    });
    register("statusBarDemo.warningBackground", () => {
        const item = lspItem();
        item.text = "$(warning) LSP slow";
        item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    });
    // Not an error/warning background: dropped, as in VS Code, and the item says what it read back.
    register("statusBarDemo.otherBackground", () => {
        const item = lspItem();
        item.backgroundColor = new vscode.ThemeColor("editor.background");
        item.text = "LSP bg " + (item.backgroundColor === undefined ? "undefined" : item.backgroundColor.id);
    });
    register("statusBarDemo.killHost", () => {
        // Deferred exit: the command call's response must reach the editor first.
        setTimeout(() => process.exit(1), 10);
    });

    context.subscriptions.push(demo);
};
