import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-auth-demo");

export default defineScenario({
    name: "authentication-sign-in",
    title: "vscode.authentication: an extension signs in through another extension's provider",
    seedUserData: userData,
    cols: 80,
    rows: 24,
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Auth Demo: Sign In");
        await editor.waitForText((t) => t.includes("Auth Demo: Sign In"));
        await editor.sendKey("Enter");

        // The modal wraps its message: the provider's label lands on the next line.
        await editor.waitForText((t) => t.includes("wants to sign in using") && t.includes("Demo Cloud."), {
            timeoutMs: 20_000,
        });
        await editor.capture("consent");
        await editor.sendKey("Enter");

        await editor.waitForText((t) => t.includes("User name to sign in with"), { timeoutMs: 20_000 });
        await editor.sendText("demo");
        await editor.capture("provider-input");
        await editor.sendKey("Enter");

        await editor.waitForText((t) => t.includes("Hello demo"), { timeoutMs: 20_000 });
        await editor.capture("signed-in");

        // The access is remembered: the second request is answered without a question.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Auth Demo: Sign In");
        await editor.waitForText((t) => t.includes("Auth Demo: Sign In"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("wants to sign in") && t.includes("Hello demo"));
        await editor.capture("silent");
    },
});
