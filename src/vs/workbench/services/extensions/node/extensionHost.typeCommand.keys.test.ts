import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { registerAction } from "../../../../platform/actions/common/commandAction.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { Container } from "../../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { defaultTypeAction, typeAction } from "../../../browser/actions/editorEditActions.ts";
import { EditorServiceDIToken } from "../../editor/common/editorService.ts";

const FIXTURE = extensionFixture("test.typeCommand", "typeCommand.cjs");

/** Keys pressed in the live editor, not `executeCommand`: an extension overriding `type` (vim) gets every one. */
describe("ExtensionHost — typed keys go through the type command (subprocess)", () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        const commandRegistry = new CommandRegistry();
        harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "ab" },
            extensions: [FIXTURE],
            commandRegistry,
        });
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => harness.group);
        accessor.bind(ContextKeyServiceDIToken, () => ({ evaluate: () => true }) as never);
        const keybindings = new KeybindingRegistry();
        registerAction(commandRegistry, keybindings, accessor, typeAction);
        registerAction(commandRegistry, keybindings, accessor, defaultTypeAction);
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

    it("without an override a key types at once, in the editor itself", () => {
        harness.app.sendKey("x");
        harness.app.sendKey("Enter");
        expect(editor().getText()).toBe("abx\n");
    });

    it("[api:commands.registerCommand] the override gets each key and Enter as { text }, the editor inserts nothing", async () => {
        await execute("override");
        await press("x", "Enter");
        expect(await execute("received")).toEqual([{ text: "x" }, { text: "\n" }]);
        expect(editor().getText()).toBe("ab");
    });

    it("[api:commands.registerCommand] keys with Ctrl or Alt, Escape and Tab do not reach the override", async () => {
        await execute("override");
        await press("Ctrl+q", "Alt+q", "Escape", "Tab");
        expect(await execute("received")).toEqual([]);
    });

    it("[api:commands.registerCommand] fast typing reaches the override in the order of the keys", async () => {
        await execute("override");
        await press("1", "2", "3", "4", "5");
        expect(await execute("received")).toEqual(["1", "2", "3", "4", "5"].map((text) => ({ text })));
    });

    it("[api:commands.executeCommand] default:type from the override types as the keyboard", async () => {
        await execute("overrideUpper");
        await press("x", "y");
        expect(editor().getText()).toBe("abXY");
        expect(editor().viewState.selections[0].active).toEqual({ line: 0, character: 4 });
    });

    it("[api:commands.registerCommand] disposing the override gives typing back to the editor", async () => {
        await execute("override");
        await press("x");
        await execute("disposeOverride");
        await press("y");
        expect(await execute("received")).toEqual([{ text: "x" }]);
        expect(editor().getText()).toBe("aby");
    });

    it("[api:commands.registerCommand] a read-only editor still sends keys to the override", async () => {
        editor().readOnly = true;
        await execute("override");
        await press("j");
        expect(await execute("received")).toEqual([{ text: "j" }]);
        expect(editor().getText()).toBe("ab");
    });

    it("[api:commands.registerCommand] an override that throws does not break the next key", async () => {
        await execute("overrideThrowing");
        await press("x");
        await press("y");
        expect(await execute("received")).toEqual([{ text: "x" }, { text: "y" }]);
        await execute("disposeOverride");
        await press("z");
        expect(editor().getText()).toBe("abz");
    });
});
