import { chmodSync, cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";
import { findTextCell } from "../helpers/frame.ts";

import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, palette, repoRoot } from "./framework.ts";

// Stock js-debug's "Debug URL" terminal links: in the JavaScript Debug Terminal a URL in the output is a link,
// Ctrl+click starts debugging a browser at it. The browser is a stub script (`runtimeExecutable` of
// `debug.javascript.debugByLinkOptions`) that writes its arguments to a marker file: the marker proves the click went
// through `handleTerminalLink` and `debug.startDebugging` (js-debug then fails to attach to it, which is not checked;
// the URL itself reaches the browser over CDP, not in its arguments). A plain terminal's URL is no link with the default
// `"on"`: js-debug keeps its own terminals by the `vscode.Terminal` object, so this also checks that
// `context.terminal` is that object.

const projectRoot = join(tmpdir(), "diode-scenario-js-debug-links");
const browserStub = join(projectRoot, "fake-browser.sh");
const marker = join(projectRoot, "browser-args.txt");
const URL = "http://localhost:4000";

/** Echoes the URL; the empty quotes split it in the command echo, so the whole URL exists only in the output. */
async function echoUrl(editor: ScenarioDriver): Promise<{ x: number; y: number }> {
    await editor.waitForText((t) => /\$\s/u.test(t), { timeoutMs: 30_000 });
    await editor.sendText(`echo "http://local""host:4000"`);
    await editor.sendKey("Enter");
    const printed = await editor.waitForText((t) => t.includes(URL));
    const at = findTextCell(printed, URL);
    if (at === null) throw new Error("the URL is not on screen");
    return at;
}

function urlUnderlined(frame: GridSnapshot, at: { x: number; y: number }): boolean {
    const style = (x: number): number => frame.cells[at.y * frame.cols + x].style;
    return Array.from({ length: URL.length }, (_, i) => style(at.x + i)).every((s) => (s & StyleFlags.Underline) !== 0);
}

export default defineScenario({
    name: "js-debug-terminal-links",
    title: "JavaScript Debugger from the marketplace: a URL in the JavaScript Debug Terminal is a Debug URL link",
    open: [projectRoot],
    installVsix: ["ms-vscode.js-debug"],
    network: true,
    cols: 140,
    rows: 40,
    env: {
        SHELL: "/bin/bash",
        PS1: "diode$ ",
        PROMPT_COMMAND: "",
    },
    skipOn: ["win32", "darwin"],
    settings: {
        "debug.javascript.debugByLinkOptions": { enabled: "on", runtimeExecutable: browserStub },
    },
    timeoutMs: 300_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        cpSync(join(repoRoot, "e2e", "fixtures", "jsDebugSample"), projectRoot, { recursive: true });
        writeFileSync(browserStub, `#!/bin/sh\nprintf '%s\\n' "$@" > '${marker}'\n`);
        chmodSync(browserStub, 0o755);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForReady();

        await palette(editor, "Debug: JavaScript Debug Terminal");
        const at = await echoUrl(editor);
        await editor.sendMouse({ action: "move", x: at.x + 3, y: at.y, ctrlKey: true });
        const deadline = Date.now() + 20_000;
        while (!urlUnderlined(await editor.captureFrame(), at)) {
            if (Date.now() > deadline) throw new Error("the URL in the JavaScript Debug Terminal is not underlined");
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        await editor.capture("debug-terminal-ctrl-hover");

        await editor.click(at.x + 3, at.y, { ctrlKey: true });
        const launched = Date.now() + 60_000;
        while (!existsSync(marker)) {
            if (Date.now() > launched) throw new Error("js-debug did not launch the browser for the link");
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        // The stub is no browser: js-debug reports it in a modal error, which is dismissed.
        await editor.waitForText((t) => t.includes("Unable to launch browser"), { timeoutMs: 30_000 });
        await editor.capture("debug-url-launched");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("Unable to launch browser"));

        await palette(editor, "Terminal: Create New Terminal");
        const plain = await echoUrl(editor);
        await editor.sendMouse({ action: "move", x: plain.x + 3, y: plain.y, ctrlKey: true });
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        if (urlUnderlined(await editor.captureFrame(), plain)) throw new Error("a plain terminal's URL is a link");
        await editor.capture("plain-terminal-no-link");
    },
});
