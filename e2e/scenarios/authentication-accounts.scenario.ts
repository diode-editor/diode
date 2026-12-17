import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-auth-demo");

/** The `account` codicon: the Nerd Font glyph or its Unicode fallback. */
const ACCOUNT_ENTRIES = ["\ueb99 1", "☺ 1"];

export default defineScenario({
    name: "authentication-accounts",
    title: "vscode.authentication: Accounts: Manage Accounts signs out of an account the extensions used",
    seedUserData: userData,
    cols: 100,
    rows: 24,
    skipOn: ["win32", "darwin"],
    async run(editor) {
        async function palette(command: string): Promise<void> {
            await editor.sendKey("F1");
            await editor.waitForNode("#quickInput");
            await editor.sendText(command);
            await editor.waitForText((t) => t.includes(command));
            await editor.sendKey("Enter");
        }

        await palette("Auth Demo: Sign In");
        await editor.waitForText((t) => t.includes("wants to sign in using"), { timeoutMs: 20_000 });
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("User name to sign in with"), { timeoutMs: 20_000 });
        await editor.sendText("demo");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Hello demo"), { timeoutMs: 20_000 });

        // The account of the registered provider, the provider's label beside it.
        await palette("Accounts: Manage Accounts");
        await editor.waitForText((t) => t.includes("Select an account to manage") && t.includes("Demo Cloud"));
        await editor.capture("accounts");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Manage 'demo'") && t.includes("Sign Out"));
        await editor.capture("account-actions");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");

        // Upstream's confirmation names the extensions that used the account.
        await editor.waitForText((t) => t.includes("has been used by") && t.includes("Auth Consumer Demo"));
        await editor.capture("confirm");
        await editor.sendKey("Enter");

        // The provider removed the session; the consumer heard it, asked again and now waits in the Accounts entry.
        await editor.waitForText((t) => ACCOUNT_ENTRIES.some((entry) => t.includes(entry)), { timeoutMs: 20_000 });
        await editor.capture("signed-out");
        await palette("Accounts: Manage Accounts");
        await editor.waitForText((t) => t.includes("There are no active accounts."));
        await editor.capture("no-accounts");
    },
});
