import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { renderElement } from "../../../../TestUtils/renderElement.ts";
import { createStatusBarHarness } from "../../browser/parts/statusbar/statusBarComponent.testUtils.ts";
import { NULL_COMMAND_SERVICE } from "../common/iCommandService.ts";
import type { IWireStatusBarItem } from "../common/wireTypes.ts";

import { ExtensionStatusBarAdapter } from "./extensionStatusBarAdapter.ts";

const LEFT_TEXT = " legacy ";
const RIGHT_TEXT = " Ln 1, Col 1  Tab Size: 4  UTF-8  LF  plaintext ";

/** What GitLens shows for the current line: far longer than the old 24-character cut. */
const BLAME = "You, 3 days ago - fix(statusbar): cut the extension item as VS Code does";

describe("ExtensionStatusBarAdapter — the item in the frame", () => {
    let savedEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
        // The terminal-environment segment then deterministically reads "legacy".
        delete process.env.TMUX;
        delete process.env.TMUX_PANE;
        delete process.env.SSH_CONNECTION;
        delete process.env.SSH_CLIENT;
        delete process.env.SSH_TTY;
        delete process.env.COLORTERM;
        delete process.env.TERM_PROGRAM;
        process.env.TERM = "xterm-256color";
    });

    afterEach(() => {
        process.env = savedEnv;
    });

    function setup(item: Partial<IWireStatusBarItem>): (width: number) => string {
        const harness = createStatusBarHarness();
        harness.source.openEditor();
        const adapter = new ExtensionStatusBarAdapter(harness.statusBarService, NULL_COMMAND_SERVICE);
        adapter.update({ handle: 1, id: "blame", alignment: "left", text: BLAME, ...item });
        return (width) =>
            renderElement(harness.component.view, width, 1, { themeVars: true }).screenToString().split("\n")[0];
    }

    function between(left: string, right: string, width: number): string {
        return ` ${left}${" ".repeat(width - 2 - left.length - right.length)}${right} `;
    }

    it("a 200-column terminal shows a 60-character item whole [api:StatusBarItem.text]", () => {
        const text = BLAME.slice(0, 60);
        expect(text).toHaveLength(60);
        const line = setup({ text })(200);

        expect(line).toBe(between(`${LEFT_TEXT} ${text} `, RIGHT_TEXT, 200));
    });

    it("an item is at most 40% of the terminal, its text ending in an ellipsis [api:StatusBarItem.text]", () => {
        const text = BLAME.repeat(2);
        const line = setup({ text })(200);

        // 80 columns: the two edge spaces and 77 characters with the ellipsis.
        expect(line).toBe(between(`${LEFT_TEXT} ${text.slice(0, 77)}… `, RIGHT_TEXT, 200));
    });

    it("the limit follows the terminal width after a resize [api:StatusBarItem.text]", () => {
        const render = setup({ text: BLAME });
        expect(render(200)).toBe(between(`${LEFT_TEXT} ${BLAME} `, RIGHT_TEXT, 200));

        expect(render(100)).toBe(between(`${LEFT_TEXT} ${BLAME.slice(0, 37)}… `, RIGHT_TEXT, 100));
    });

    it("on 80 columns nothing overlaps: the right group loses its leftmost segment whole", () => {
        const line = setup({ text: BLAME })(80);

        expect(line).toBe(between(`${LEFT_TEXT} ${BLAME.slice(0, 29)}… `, " Tab Size: 4  UTF-8  LF  plaintext ", 80));
    });

    it("a right item of the highest priority, leftmost in its group, is the first to go", () => {
        const line = setup({ alignment: "right", priority: 1000 })(80);

        expect(line).toBe(between(LEFT_TEXT, RIGHT_TEXT, 80));
    });
});
