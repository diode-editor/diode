import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { SPINNER_FRAMES } from "../../src/vs/platform/progress/common/progressService.ts";
import { clickMenuItem } from "../helpers/bookmarksFixture.ts";
import { fgAfterText, findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `demo-test-controller`'s `invalidateTestResults`: after a run "Invalidate Results" in the menu of `adds` dims its
// icons in the Test Explorer and on the gutter, `fails` stays bright; the command without a test dims all of them; a
// new run lights them again.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-outdated-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");
const file = join(workspace, "src", "math.test.js");

const MATH = `describe("math", () => {
    it("adds", () => {});
    it("fails", () => {});
});
`;

function spins(text: string): boolean {
    return SPINNER_FRAMES.some((glyph) => text.includes(glyph));
}

/** The color of the state icon before the test's row in the tree. */
async function iconFg(editor: ScenarioDriver, row: string): Promise<number> {
    return fgAfterText(await editor.captureFrame(), row, -2);
}

/** Waits for the row's icon to leave `color`. */
async function waitIconChange(editor: ScenarioDriver, row: string, color: number): Promise<void> {
    for (const deadline = Date.now() + 10_000; (await iconFg(editor, row)) === color; ) {
        if (Date.now() > deadline) throw new Error(`the icon of ${row} keeps its color`);
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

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
            (t) => t.includes(" 1/2 ") && t.includes("fails 20ms") && t.includes("adds 10ms") && !spins(t),
            { timeoutMs: 20_000 },
        );
        const green = await iconFg(editor, "adds 10ms");
        const red = await iconFg(editor, "fails 20ms");
        await editor.capture("after the run: the icons in the tree and on the gutter are bright");

        const adds = findTextCell(ran, "adds 10ms");
        if (adds === null) throw new Error("no row of adds");
        await editor.sendMouse({ ...adds, button: "right", action: "press" });
        await editor.sendMouse({ ...adds, button: "right", action: "release" });
        await editor.waitForText((t) => t.includes("Invalidate Results"));
        await clickMenuItem(editor, "Invalidate Results");
        await waitIconChange(editor, "adds 10ms", green);
        if ((await iconFg(editor, "fails 20ms")) !== red) throw new Error("fails went outdated with adds");
        await editor.capture("adds is outdated: its icons are dimmed, fails is as bright as before");

        await editor.sendKey("Alt+x");
        await waitIconChange(editor, "fails 20ms", red);
        await editor.capture("all results are outdated: every icon is dimmed");

        await editor.sendKey("Alt+u");
        await editor.waitForText(spins, { timeoutMs: 10_000 });
        await editor.waitForText((t) => t.includes(" 1/2 ") && !spins(t), { timeoutMs: 20_000 });
        if ((await iconFg(editor, "adds 10ms")) !== green) throw new Error("the new result is not bright");
        await editor.capture("a new run: the icons are bright again");
    },
});
