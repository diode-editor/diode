import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { registerTypeActions } from "../../../../../TestUtils/typeActions.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";

const FIXTURE = extensionFixture("test.typeCommand", "typeCommand.cjs");

/** Keys pressed in the live editor, not `executeCommand`: an extension overriding `type` (vim) gets every one. */
describe("ExtensionHost — typed keys through the type command, edges (subprocess)", () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "ab" },
            extensions: [FIXTURE],
        });
        registerTypeActions(harness);
        editor().focusEditor();
        editor().viewState.selections = [createCursorSelection(0, 2)];
        await settle();
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const execute = (id: string): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(`test.type.${id}`));
    const editor = () => {
        const pane = harness.group.getActiveEditor();
        if (pane === null) throw new Error("no active editor");
        return pane;
    };
    const press = async (...keys: string[]): Promise<void> => {
        for (const key of keys) harness.app.sendKey(key);
        await settle();
    };

    it("[api:commands.registerCommand] Shift letters, space, punctuation and Cyrillic reach the override as typed", async () => {
        await execute("override");
        await press("Shift+x", " ", "!", "ж");
        expect(await execute("received")).toEqual(["X", " ", "!", "ж"].map((text) => ({ text })));
        expect(editor().getText()).toBe("ab");
    });

    it("[api:commands.executeCommand] fast keys through an async override land in order", async () => {
        await execute("overrideUpper");
        await press("a", "b", "c", "d", "e", "f", "g", "h");
        await harness.flushRpc(20);
        await settle();
        expect(editor().getText()).toBe("abABCDEFGH");
    });

    it("[api:commands.registerCommand] after the extension host restarts the override is gone and typing inserts", async () => {
        await execute("override");
        await harness.openFolder(harness.tmpDir);
        await settle();
        await press("q");
        expect(editor().getText()).toBe("abq");
    });
});
