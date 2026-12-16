import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-auth-demo");

/** The `account` codicon: the Nerd Font glyph or its Unicode fallback. */
const ACCOUNT_ENTRIES = ["\ueb99 1", "☺ 1"];

export default defineScenario({
    name: "authentication-requests",
    title: "vscode.authentication: a passive getSession waits in the Accounts entry, signing in from its list",
    seedUserData: userData,
    cols: 100,
    rows: 24,
    skipOn: ["win32", "darwin"],
    async run(editor) {
        // `createIfNone: false`: no question, a sign-in request in the status bar instead.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Auth Demo: Check Session");
        await editor.waitForText((t) => t.includes("Auth Demo: Check Session"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => ACCOUNT_ENTRIES.some((entry) => t.includes(entry)), { timeoutMs: 20_000 });
        await editor.capture("request");

        const frame = await editor.captureFrame();
        const entry = ACCOUNT_ENTRIES.map((text) => findTextCell(frame, text)).find((cell) => cell !== null);
        if (entry === undefined || entry === null) throw new Error("the Accounts entry is not on screen");
        await editor.click(entry.x, entry.y);
        await editor.waitForText((t) => t.includes("Sign in with Demo Cloud to use Auth Consumer Demo (1)"));
        await editor.capture("requests-list");
        await editor.sendKey("Enter");

        // The provider's own sign-in; the session it adds settles the request and tells the consumer.
        await editor.waitForText((t) => t.includes("User name to sign in with"), { timeoutMs: 20_000 });
        await editor.sendText("demo");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Hello demo") && !ACCOUNT_ENTRIES.some((e) => t.includes(e)), {
            timeoutMs: 20_000,
        });
        await editor.capture("signed-in");
    },
});
