import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";

import { type InputBoxOptions, QuickInputServiceDIToken } from "./parts/quickinput/quickInputService.ts";

const PROMPT = "Commit message";

describe("Workbench — a quick input that loses the focus", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-focus-out-", files: { "alpha.txt": "first\nsecond\n" } });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function start(closeOnFocusLost = true): Promise<void> {
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("alpha.txt"),
            focusEditor: true,
            configurationService: createTestConfigurationService({
                "workbench.quickOpen.closeOnFocusLost": closeOnFocusLost,
            }),
        });
        await h.workbench.activate();
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    function ask(options: InputBoxOptions): { answer: () => string | undefined } {
        let answer: string | undefined = "pending";
        void h.container
            .get(QuickInputServiceDIToken)
            .input({ prompt: PROMPT, ...options })
            .then((value) => {
                answer = value;
            });
        expect(screen()).toContain(PROMPT);
        return { answer: () => answer };
    }

    /** The last row of the editor, far below the picker. */
    async function clickEditor(): Promise<void> {
        h.testApp.render();
        const editor = h.testApp.querySelector("EditorElement")!;
        const { x, y } = editor.globalPosition;
        simulateClick(h.testApp, x + editor.layoutSize.width - 5, y + editor.layoutSize.height - 2);
        await flushMicrotasks();
    }

    async function clickPicker(): Promise<void> {
        h.testApp.render();
        const { x, y } = h.testApp.querySelector("#quickInput")!.globalPosition;
        simulateClick(h.testApp, x + 5, y + 1);
        await flushMicrotasks();
    }

    async function press(...keys: string[]): Promise<void> {
        for (const key of keys) h.testApp.sendKey(key);
        await flushMicrotasks();
    }

    const text = (): string => h.activeEditor().getText();

    it("without ignoreFocusOut a click in the editor closes it", async () => {
        await start();
        const { answer } = ask({});
        await clickEditor();
        expect(screen()).not.toContain(PROMPT);
        expect(answer()).toBeUndefined();
    });

    it("with ignoreFocusOut the editor gets the click and the keys, and the picker keeps its text for the way back", async () => {
        await start();
        const { answer } = ask({ ignoreFocusOut: true });
        await press("f", "i", "x");

        await clickEditor();
        await press("!");
        expect(text()).toContain("!");
        expect(screen()).toContain("fix");
        // Escape belongs to the editor now, and so do its bound keys: Home is a command there.
        await press("Escape", "Home", "?");
        expect(text()).toMatch(/^\?.*!$/m);
        expect(screen()).toContain(PROMPT);
        expect(answer()).toBe("pending");

        await clickPicker();
        await press("e", "s");
        expect(screen()).toContain("fixes");
        await press("Enter");
        expect(answer()).toBe("fixes");
        expect(screen()).not.toContain(PROMPT);
    });

    it("the side bar it was opened from is hidden meanwhile: closing gives the keys to the editor", async () => {
        await start();
        h.testApp.render();
        const tree = h.testApp.querySelector("TreeViewElement")!;
        tree.focus();
        expect(h.testApp.focusedElement).toBe(tree);
        ask({});
        await h.commands.execute("workbench.action.toggleSidebarVisibility");
        await press("Escape", "!");
        expect(screen()).not.toContain(PROMPT);
        expect(text()).toContain("!");
    });

    it("Escape in the picker closes it, and the editor clicked meanwhile gets the focus", async () => {
        await start();
        const { answer } = ask({ ignoreFocusOut: true });
        await clickEditor();
        await clickPicker();
        await press("Escape");
        expect(answer()).toBeUndefined();
        await press("!");
        expect(text()).toContain("!");
    });

    it("while the picker has the focus, a workbench shortcut does not act behind it", async () => {
        await start();
        ask({ ignoreFocusOut: true });
        await press("Ctrl+N");
        expect(text()).toContain("first");
        await clickEditor();
        await press("Ctrl+N");
        expect(text()).toBe("");
    });

    it("Ctrl+P from the editor replaces the picker left open", async () => {
        await start();
        const { answer } = ask({ ignoreFocusOut: true });
        await clickEditor();
        await press("Ctrl+P");
        expect(answer()).toBeUndefined();
        expect(screen()).not.toContain(PROMPT);
        expect(h.testApp.querySelector("#quickInput")!.hidden).toBe(false);
    });

    it("closing the editor behind the picker leaves the focus to the editor that is left", async () => {
        await start();
        h.commands.execute("workbench.action.files.newUntitledFile");
        await flushMicrotasks();
        ask({ ignoreFocusOut: true });
        h.commands.execute("workbench.action.closeActiveEditor");
        await flushMicrotasks();
        await clickPicker();
        await press("Escape");
        await press("!");
        expect(text()).toContain("!first");
    });

    it("closeOnFocusLost: false keeps every picker, and Quick Open changes its mode from the editor", async () => {
        await start(false);
        const { answer } = ask({});
        await clickEditor();
        expect(screen()).toContain(PROMPT);
        expect(answer()).toBe("pending");

        h.commands.execute("workbench.action.quickOpen");
        await clickEditor();
        await press("F1");
        expect(h.testApp.querySelector("#quickInput")!.inspectState()).toMatchObject({ query: ">" });

        await clickEditor();
        await press("F1", "z");
        expect(h.testApp.querySelector("#quickInput")!.inspectState()).toMatchObject({ query: ">z" });
    });
});
