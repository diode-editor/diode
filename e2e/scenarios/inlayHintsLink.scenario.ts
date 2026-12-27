import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findTextCell, isRunUnderlined } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// `demo-inlay-hints` gives the part `left` of its parameter hint the location of the parameter in `defs.ts`, and the
// part `:` a command. The definition is asked in `defs.ts`, which is not open yet.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-inlay-hints-link-"));
const tsFile = join(sampleDir, "sample.ts");
const HINTED = "add(left: 1, 2);";

export default defineScenario({
    name: "inlay-hints-link",
    title: "Ctrl+click on a part of an inlay hint goes to its definition or runs its command",
    seedUserData: resolve(repoRoot, "e2e", "fixtures", "user-data-with-inlay-hints"),
    open: [sampleDir, tsFile],
    cols: 90,
    rows: 16,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(tsFile, 'import { add } from "./defs";\nadd(1, 2);\n');
        writeFileSync(
            join(sampleDir, "defs.ts"),
            "// The sum.\nexport function add(left: number, right: number) {\n    return left + right;\n}\n",
        );
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes(HINTED), { timeoutMs: 20_000 });
        await editor.waitForReady();
        const at = findTextCell(await editor.captureFrame(), "left:");
        if (at === null) throw new Error("the hint is not on the frame");

        const waitForUnderlinedName = (): Promise<unknown> =>
            waitUntil(
                () => editor.captureFrame(),
                (frame) => isRunUnderlined(frame, at, "left".length),
                { describe: "`left` underlined, `:` not", timeoutMs: 10_000, intervalMs: 100 },
            );

        await editor.sendMouse({ action: "move", button: "none", x: at.x + 1, y: at.y });
        await waitForUnderlinedName();
        await editor.capture("the-part-under-the-mouse");
        await editor.sendMouse({ action: "move", button: "none", x: at.x + 1, y: at.y, ctrlKey: true });
        await waitForUnderlinedName();
        await editor.capture("the-same-with-ctrl");

        await editor.click(at.x + 4, at.y, { ctrlKey: true });
        await editor.waitForText((t) => t.includes("Hello from the hint of left"));
        await editor.capture("the-command-has-run");

        await editor.click(at.x + 1, at.y, { ctrlKey: true });
        await editor.waitForText((t) => t.includes("export function add(") && t.includes("Ln 2, Col 21"));
        await editor.capture("the-parameter-in-the-other-file");
    },
});
