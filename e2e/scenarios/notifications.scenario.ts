import { resolve } from "node:path";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// A message with buttons is the only way into sign-up for AI completions (Supermaven): this checks that the answer
// reaches the extension (a line in the "Diode Notify" Output channel).

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-notifications-probe");

async function runProbeCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.sendKey("Enter");
}

/** The toast covers the bottom rows of Output, so the channel is read directly; `times` — how often `line` is there. */
async function waitForOutput(editor: ScenarioDriver, line: string, times = 1): Promise<void> {
    const deadline = Date.now() + 20000;
    while ((await editor.getOutput("Diode Notify")).split(line).length <= times) {
        if (Date.now() > deadline) throw new Error(`"${line}" is not in the Diode Notify channel`);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
}

/** Clicks the first cell of `text` on screen. */
async function clickText(editor: ScenarioDriver, text: string): Promise<void> {
    const frame = await editor.captureFrame();
    for (let y = 0; y < frame.rows; y++) {
        const line = frame.cells
            .slice(y * frame.cols, (y + 1) * frame.cols)
            .map((cell) => cell.char)
            .join("");
        const x = line.indexOf(text);
        if (x >= 0) {
            await editor.click(x, y);
            return;
        }
    }
    throw new Error(`"${text}" is not on screen`);
}

export default defineScenario({
    name: "notifications",
    title: "Extension messages with buttons (show*Message) and env.openExternal",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Diode Notify"), { timeoutMs: 30000 });

        await runProbeCommand(editor, "Show Error");
        await editor.waitForText((t) => t.includes("tsserver: crashed 3 times") && t.includes("×"), {
            timeoutMs: 20000,
        });
        await editor.capture("error-toast");

        // The toast doesn't take focus; its border says how to reach the buttons.
        await runProbeCommand(editor, "Ask Activate");
        await editor.waitForText((t) => t.includes("Use free version") && t.includes("F6"), { timeoutMs: 20000 });
        await editor.capture("question");

        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes("Enter — choose"));
        await editor.capture("question-focused");

        await editor.sendKey("ArrowRight");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ask returned: Use free version"), { timeoutMs: 20000 });
        await editor.capture("answer-delivered");

        await runProbeCommand(editor, "Show Many");
        await editor.waitForText((t) => t.includes("Message one") && t.includes("more"), { timeoutMs: 20000 });
        await editor.capture("stack");

        await runProbeCommand(editor, "Clear All");
        await editor.waitForText((t) => !t.includes("Message one"), { timeoutMs: 20000 });

        // Escape returns the isCloseAffordance button.
        await runProbeCommand(editor, "Ask Modal");
        await editor.waitForText((t) => t.includes("Delete 12 files permanently?"), { timeoutMs: 20000 });
        await editor.capture("modal");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => t.includes("Modal returned: item:Cancel"), { timeoutMs: 20000 });

        // No browser in a container or over ssh: the URL goes to the clipboard and is shown in a message.
        await runProbeCommand(editor, "Open External");
        await editor.waitForText((t) => t.includes("Link copied to clipboard"), { timeoutMs: 20000 });
        await editor.capture("open-external-fallback");
        // The toast covers the bottom rows of Output; without clearing it the extension's new line isn't in the frame.
        await runProbeCommand(editor, "Clear All");
        await editor.waitForText((t) => t.includes("openExternal returned: true"), { timeoutMs: 20000 });

        // `[label](command:...)` in a message: only the label is shown, a click runs the command with its arguments.
        await runProbeCommand(editor, "Show Link");
        await editor.waitForText((t) => t.includes("Build done. Show log or site"), { timeoutMs: 20000 });
        await editor.capture("link-toast");
        await clickText(editor, "Show log");
        await waitForOutput(editor, 'Link ran with: ["log",1]');
        await editor.capture("link-ran");

        // A toast without buttons is reachable by keyboard too: F6 focuses its first link, Enter runs it,
        // Escape closes the toast and focus goes back to the editor.
        await editor.sendKey("F6");
        await editor.capture("passive-link-focused");
        await editor.sendKey("Enter");
        await waitForOutput(editor, 'Link ran with: ["log",1]', 2);
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("Build done."), { timeoutMs: 20000 });

        // The keyboard: F6 to the button, Shift+Tab back to the link, Enter — the question stays unanswered.
        await runProbeCommand(editor, "Ask With Link");
        await editor.waitForText((t) => t.includes("Index is stale. Why?"), { timeoutMs: 20000 });
        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes("Enter — choose"));
        await editor.sendKey("Shift+Tab");
        await editor.capture("link-focused");
        await editor.sendKey("Enter");
        await waitForOutput(editor, 'Link ran with: ["why"]');
        await editor.sendKey("Escape");
        await waitForOutput(editor, "Ask with link returned: closed without a choice");

        await runProbeCommand(editor, "Clipboard Round Trip");
        // Wait on the line prefix: the full text is clipped by the Output panel width.
        await editor.waitForText((t) => t.includes("clipboard readText: clipboard-from"), { timeoutMs: 20000 });
        await editor.capture("clipboard");
    },
});
