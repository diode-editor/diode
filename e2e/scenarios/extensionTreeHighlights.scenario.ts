import { resolve } from "node:path";

import { bgAfterText, findTextCell } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// `TreeItemLabel.highlights`: "Tree Outline: Find Targets" marks "er" in the labels and fires `onDidChangeTreeData`;
// the rows are redrawn with the match on `list.filterMatchBackground`, the rest of the label as before.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-tree-outline");

export default defineScenario({
    name: "extension-tree-highlights",
    title: "Extension tree view: matches highlighted in row labels",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 120,
    rows: 32,
    // Extension host scenario: the CI safety net runs on Linux only (like webviewNoop).
    skipOn: ["win32"],
    userKeybindings: [{ key: "f7", command: "treeOutline.findTargets" }],
    async run(editor) {
        const start = await editor.waitForText((t) => t.includes("greeting") && t.includes("RUN TARGETS"));
        const header = findTextCell(start, "RUN TARGETS");
        if (header === null) throw new Error('"RUN TARGETS" is not on screen');
        // A foreign section in Explorer starts collapsed, as upstream.
        await editor.click(header.x, header.y);
        const before = await editor.waitForText((t) => t.includes("server"), { timeoutMs: 15000 });
        const plain = bgAfterText(before, "server");

        await editor.sendKey("F7");
        const frame = await waitUntil(
            () => editor.captureFrame(),
            (shown) => bgAfterText(shown, "server", 1) !== plain,
            { describe: 'the match highlighted in "server"', timeoutMs: 10_000 },
        );
        // s·er·v·er: only the first "er" is in the range.
        const marked = [0, 1, 2, 3, 4, 5].map((dx) => bgAfterText(frame, "server", dx) !== plain);
        if (marked.join() !== "false,true,true,false,false,false") {
            throw new Error(`"server" is highlighted at the wrong cells: ${marked.join()}`);
        }
        await editor.capture("highlights");
    },
});
