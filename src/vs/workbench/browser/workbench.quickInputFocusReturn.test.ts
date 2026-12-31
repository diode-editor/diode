import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";

import { QuickInputServiceDIToken } from "./parts/quickinput/quickInputService.ts";

// The menu bar only holds the focus on the way back to the picker; it is not a place the user worked in. Closing the
// picker must bring the keys back to the editor.
describe("Workbench — closing a quick input after a visit to the menu bar", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-focus-return-", files: { "alpha.txt": "first\nsecond\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("alpha.txt"), focusEditor: true });
        await h.workbench.activate();
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function press(...keys: string[]): Promise<void> {
        for (const key of keys) h.testApp.sendKey(key);
        await flushMicrotasks();
    }

    async function clickAt(x: number, y: number): Promise<void> {
        simulateClick(h.testApp, x, y);
        await flushMicrotasks();
        h.testApp.render();
    }

    function pickerIsOpen(): boolean {
        h.testApp.render();
        return !h.testApp.querySelector("#quickInput")!.hidden;
    }

    it("Quick Open: Tab, Shift+Tab, Escape returns the keys to the editor", async () => {
        await press("Ctrl+P");
        expect(pickerIsOpen()).toBe(true);
        await press("Tab", "Shift+Tab", "Escape");
        expect(pickerIsOpen()).toBe(false);

        await press("!");
        expect(h.activeEditor().getText()).toContain("!first");
    });

    it("an input box with ignoreFocusOut: a menu opened and left by a click on the box, then Escape", async () => {
        void h.container.get(QuickInputServiceDIToken).input({ prompt: "Commit message", ignoreFocusOut: true });
        expect(pickerIsOpen()).toBe(true);

        const menuBar = h.testApp.querySelector("#menuBar")!.globalPosition;
        await clickAt(menuBar.x + 4, menuBar.y);
        expect(h.testApp.backend.screenToString()).toContain("New Untitled File");
        const picker = h.testApp.querySelector("#quickInput")!;
        await clickAt(picker.globalPosition.x + picker.layoutSize.width - 5, picker.globalPosition.y + 1);
        expect(h.testApp.backend.screenToString()).not.toContain("New Untitled File");
        expect(pickerIsOpen()).toBe(true);

        await press("Escape");
        expect(pickerIsOpen()).toBe(false);
        await press("!");
        expect(h.activeEditor().getText()).toContain("!first");
    });
});
