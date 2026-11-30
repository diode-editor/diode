"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * Todo Tree's `ripgrepPath()`: `path.join(appRoot, …)` and `existsSync` right in activate(). Astro and Volar take
 * the `tsdk` from `<appRoot>/extensions/node_modules/typescript/lib` and read its version from the package.json.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    const rg = process.platform === "win32" ? "rg.exe" : "rg";
    const found = fs.existsSync(path.join(vscode.env.appRoot, "node_modules", "@vscode", "ripgrep", "bin", rg));
    const typescript = path.join(vscode.env.appRoot, "extensions", "node_modules", "typescript");
    let typescriptVersion = null;
    try {
        typescriptVersion = JSON.parse(fs.readFileSync(path.join(typescript, "package.json"), "utf8")).version;
    } catch {}
    const typescriptFound = fs.existsSync(path.join(typescript, "lib", "typescript.js"));
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000);
    item.text = found && typescriptFound && typescriptVersion !== null ? "appRoot-ok" : "appRoot-missing";
    item.show();
    context.subscriptions.push(item);
    vscode.commands.registerCommand("test.appRoot.probe", () => ({
        appRoot: vscode.env.appRoot,
        found,
        typescriptVersion,
    }));
};

exports.deactivate = function deactivate() {};
