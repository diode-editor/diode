import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";
import { KeybindingRegistryDIToken, parseKeybinding } from "../../platform/keybinding/common/keybindingRegistry.ts";

import { QuickInputServiceDIToken } from "./parts/quickinput/quickInputService.ts";
import type { QuickPickSession, QuickPickSessionItem } from "./parts/quickinput/quickPickSession.ts";

/** The keys of a text field are workbench commands in the app: they must not reach the field of a disabled picker. */
describe("Workbench — a disabled quick input", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let pick: QuickPickSession<QuickPickSessionItem>;
    let values: string[];

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-disabled-input-", files: { "alpha.txt": "first\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("alpha.txt"), focusEditor: true });
        await h.workbench.activate();
        values = [];
        pick = h.container.get(QuickInputServiceDIToken).createQuickPick({
            onDidChangeValue: (value) => values.push(value),
            onDidAccept: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidHide: () => undefined,
        });
        pick.update({ value: "draft", valueSelection: [0, 5], ignoreFocusOut: true });
        pick.show();
        values.length = 0;
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function press(...keys: string[]): Promise<void> {
        for (const key of keys) h.testApp.sendKey(key);
        await flushMicrotasks();
    }

    it("the field's own commands leave its text and selection alone, and no key acts behind the picker", async () => {
        pick.update({ enabled: false });
        await press("Backspace", "Delete", "Ctrl+X", "Ctrl+V", "Ctrl+Z", "ArrowRight", "Home", "q", "Ctrl+N");
        expect(values).toEqual([]);
        expect(h.activeEditor().getText()).toBe("first\n");

        pick.update({ enabled: true });
        await press("n");
        expect(values).toEqual(["n"]);
    });

    it("Escape gives the focus back to the editor", async () => {
        pick.update({ enabled: false });
        await press("Escape", "!");
        expect(pick.visible).toBe(false);
        expect(h.activeEditor().getText()).toBe("!first\n");
    });

    it("the user's own key for closeQuickOpen closes it", async () => {
        h.container
            .get(KeybindingRegistryDIToken)
            .register(parseKeybinding("ctrl+g"), "workbench.action.closeQuickOpen");
        pick.update({ enabled: false });
        await press("Ctrl+G");
        expect(pick.visible).toBe(false);
    });

    it("enabled while the user works in the editor, it does not take the focus", async () => {
        pick.update({ enabled: false });
        h.testApp.render();
        const editor = h.testApp.querySelector("EditorElement")!;
        const { x, y } = editor.globalPosition;
        simulateClick(h.testApp, x + editor.layoutSize.width - 5, y + editor.layoutSize.height - 2);
        pick.update({ enabled: true });
        await press("!");
        expect(h.activeEditor().getText()).toContain("!");
        expect(values).toEqual([]);
    });
});
