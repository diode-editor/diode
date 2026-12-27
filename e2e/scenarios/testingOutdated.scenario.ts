import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { frameToText } from "../helpers/frame.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// `demo-test-controller`'s `invalidateTestResults`: after a run "Invalidate Results" in the menu of `adds` dims its
// icons in the Test Explorer and on the gutter, `fails` stays bright; the command without a test dims all of them; a
// new run lights them again. The colors are checked by the unit tests, the frames show them.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-outdated-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");
const file = join(workspace, "src", "math.test.js");

const MATH = `describe("math", () => {
    it("adds", () => {});
    it("fails", () => {});
});
`;

const SPINNER = /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/;

export default defineScenario({
    name: "testing-outdated",
    title: "Outdated test results: dimmed icons in the Test Explorer and on the gutter until the next run",
    seedUserData: userData,
    open: [workspace, file],
    cols: 110,
    rows: 24,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    settings: { "testing.automaticallyOpenTestResults": "neverOpen" },
    // J, K, U, X: F/E/S/V/G/H/T are menu bar mnemonics and O is the SS3 prefix.
    userKeybindings: [
        { key: "alt+j", command: "workbench.view.extension.test" },
        { key: "alt+k", command: "demoTests.discover" },
        { key: "alt+u", command: "testing.runAll" },
        { key: "alt+x", command: "demoTests.invalidate" },
    ],
    async prepare() {
        mkdirSync(join(workspace, "src"), { recursive: true });
        writeFileSync(file, MATH);
    },
    async run(editor) {
        await editor.waitForReady();
        await editor.waitForText((t) => t.includes('it("fails"'));
        await editor.sendKey("Alt+k");
        await editor.sendKey("Alt+j");
        await editor.waitForText((t) => t.includes(" src") && t.includes("No test results yet."), {
            timeoutMs: 20_000,
        });
        // A failed test's parents expand after the run.
        await editor.sendKey("Alt+u");
        const ran = await editor.waitForText(
            (t) => t.includes(" 1/2 ") && t.includes("fails 20ms") && t.includes("adds 10ms") && !SPINNER.test(t),
            { timeoutMs: 20_000 },
        );
        await editor.capture("after the run: the icons in the tree and on the gutter are bright");

        const rows = frameToText(ran).split("\n");
        const y = rows.findIndex((row) => row.includes("adds 10ms"));
        const x = rows[y].indexOf("adds 10ms");
        await editor.sendMouse({ x, y, button: "right", action: "press" });
        await editor.sendMouse({ x, y, button: "right", action: "release" });
        const menu = frameToText(await editor.waitForText((t) => t.includes("Invalidate Results"))).split("\n");
        const item = menu.findIndex((row) => row.includes("Invalidate Results"));
        await editor.click(menu[item].indexOf("Invalidate Results"), item);
        await editor.waitForText((t) => !t.includes("Invalidate Results"));
        await editor.capture("adds is outdated: its icons are dimmed, fails is as bright as before");

        await editor.sendKey("Alt+x");
        await editor.capture("all results are outdated: every icon is dimmed");

        await editor.sendKey("Alt+u");
        await editor.waitForText((t) => SPINNER.test(t), { timeoutMs: 10_000 });
        await editor.waitForText((t) => t.includes(" 1/2 ") && !SPINNER.test(t), { timeoutMs: 20_000 });
        await editor.capture("a new run: the icons are bright again");
    },
});
