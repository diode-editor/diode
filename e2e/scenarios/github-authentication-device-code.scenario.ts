import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

/** A consumer of the `github` provider, and a fake github.com in place of the network (a fixed one-time code). */
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-github-demo");

export default defineScenario({
    name: "github-authentication-device-code",
    title: "Built-in GitHub Authentication over SSH: the device code, the link handed over, then a personal access token",
    seedUserData: userData,
    cols: 100,
    rows: 26,
    // As over SSH: no graphical session, so opening github.com hands the link over instead of a browser.
    env: { DISPLAY: "", WAYLAND_DISPLAY: "" },
    skipOn: ["win32", "darwin"],
    async run(editor) {
        /** A toast button, by its label: `[ Cancel ]`, `[ Yes ]`. */
        async function clickButton(label: string): Promise<void> {
            const cell = findTextCell(await editor.captureFrame(), `[ ${label} ]`);
            if (cell === null) throw new Error(`no [ ${label} ] on screen`);
            await editor.click(cell.x + 2, cell.y);
        }

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("GitHub Demo: Sign In");
        await editor.waitForText((t) => t.includes("GitHub Demo: Sign In"));
        await editor.sendKey("Enter");

        await editor.waitForText((t) => t.includes("wants to sign in using") && t.includes("GitHub."), {
            timeoutMs: 20_000,
        });
        await editor.sendKey("Enter");

        await editor.waitForText(
            (t) => t.includes("Your Code: DIOD-E123") && t.includes("Copy & Continue to Browser"),
            {
                timeoutMs: 20_000,
            },
        );
        await editor.capture("one-time-code");
        await editor.sendKey("Enter");

        await editor.waitForText(
            (t) =>
                t.includes("Link copied to clipboard:") &&
                t.includes("https://github.com/login/device") &&
                t.includes("paste your one-time code: DIOD-E123") &&
                t.includes("Cancel"),
            { timeoutMs: 20_000 },
        );
        await editor.capture("waiting-for-github");

        // Cancel offers upstream's other way: a personal access token.
        await clickButton("Cancel");
        await editor.waitForText(
            (t) => t.includes("Having trouble logging in?") && t.includes("(personal access token)"),
            {
                timeoutMs: 20_000,
            },
        );
        await editor.capture("another-way");
        await clickButton("Yes");
        await editor.waitForText((t) => t.includes("Continue to GitHub to create a Personal Access Token (PAT)"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("GitHub Personal Access Token - read:user"));
        await editor.capture("personal-access-token");
    },
});
