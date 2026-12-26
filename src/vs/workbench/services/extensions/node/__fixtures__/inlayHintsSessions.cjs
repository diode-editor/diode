"use strict";

/**
 * Fixture for extensionHost.inlayHints.sessions.test.ts. Every answer is one new hint, and the extension keeps only a
 * weak reference to it: `inlayHintsSessions.alive` collects garbage and tells which answers the host still holds.
 * `inlayHintsSessions.mode` chooses what is answered; `slow` takes 100 ms, `failOnce` fails the first resolve.
 */
exports.activate = function activate(context) {
    const vscode = require("vscode");
    require("node:v8").setFlagsFromString("--expose-gc");
    const gc = require("node:vm").runInNewContext("gc");
    const answers = [];
    const runs = [];
    const cancelledAtAnswer = [];
    let mode = "plain";
    let resolves = 0;

    class Provider {
        constructor() {
            this.name = "this is kept";
        }
        async provideInlayHints(_document, _range, token) {
            const at = new vscode.Position(0, 1);
            if (mode === "invalid") {
                const empty = new vscode.InlayHint(at, "");
                answers.push(new WeakRef(empty));
                return [empty];
            }
            if (mode === "huge") {
                return Array.from({ length: 5000 }, (_, i) => {
                    const part = new vscode.InlayHintLabelPart("é😀" + String(i));
                    part.tooltip = new vscode.MarkdownString("**" + String(i) + "**");
                    return new vscode.InlayHint(at, [part]);
                });
            }
            if (mode === "slow") await new Promise((done) => setTimeout(done, 100));
            const part = new vscode.InlayHintLabelPart("hint");
            part.command = { title: "Run", command: "inlayHintsSessions.run", arguments: ["provided"] };
            part.location = new vscode.Location(vscode.Uri.parse("git:/x/a%20b.ts?ref#f"), at);
            const hint = new vscode.InlayHint(at, [new vscode.InlayHintLabelPart(""), part]);
            answers.push(new WeakRef(hint));
            cancelledAtAnswer.push(token.isCancellationRequested);
            return [hint];
        }
        async resolveInlayHint(hint) {
            resolves++;
            if (mode === "slow") await new Promise((done) => setTimeout(done, 100));
            if (mode === "failOnce" && resolves === 1) throw new Error("resolve exploded");
            hint.tooltip = this.name + " 😀\n**x**";
            hint.textEdits = [];
            const first = new vscode.InlayHintLabelPart("first");
            const second = new vscode.InlayHintLabelPart("second");
            second.command = { title: "Run", command: "inlayHintsSessions.run", arguments: ["resolved"] };
            hint.label = [first, new vscode.InlayHintLabelPart(""), second];
            return hint;
        }
    }

    const command = (name, run) => vscode.commands.registerCommand("inlayHintsSessions." + name, run);
    context.subscriptions.push(
        vscode.languages.registerInlayHintsProvider({ language: "typescript" }, new Provider()),
        command("mode", (value) => void (mode = value)),
        command("run", (value) => void runs.push(value)),
        command("runs", () => runs),
        command("cancelledAtAnswer", () => cancelledAtAnswer),
        command("resolves", () => resolves),
        command("alive", async () => {
            // A weak reference stays strong until the end of the job that made or read it.
            for (let i = 0; i < 3; i++) {
                await new Promise((done) => setTimeout(done, 5));
                gc();
            }
            return answers.flatMap((ref, i) => (ref.deref() === undefined ? [] : [i]));
        }),
    );
};
