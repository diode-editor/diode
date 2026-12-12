import * as path from "node:path";

import type { MenuEntry, MenuItemEntry, MenuSubmenuEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it, vi } from "vitest";

import { createExtensionTestHarness, EXTENSION_FIXTURES_DIR } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { MenuService } from "../../../../platform/actions/common/menuService.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { IContextMenuDelegate } from "../../../../platform/contextview/common/contextMenuDelegate.ts";
import type { IExtensionManifest } from "../../../../platform/extensions/common/iExtensionManifest.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { SetContextCommandContribution } from "../../../browser/setContextCommandContribution.ts";
import { EditorLineNumberContextMenu } from "../../../contrib/codeEditor/browser/editorLineNumberMenu.ts";
import type { NotificationService } from "../../notification/browser/notificationService.ts";
import { registerExtensionMenus } from "../common/extensionMenuContributor.ts";

// `contributes.menus["editor/lineNumber/context"]` of a synthetic extension end to end: the manifest's items in the
// line's menu by their `when` (`editorLineNumber`, `in`/`not in` an array set by `setContext`), `group@order` and a
// submenu; a picked item's command gets one argument, `{ lineNumber, uri }` with a real `vscode.Uri`.

const EXT_ID = "test.lineMenu";

const MANIFEST = {
    name: "lineMenu",
    publisher: "test",
    version: "0.0.1",
    contributes: {
        commands: [
            { command: "test.lineMenu.third", title: "Third Only" },
            { command: "test.lineMenu.mark", title: "Mark Line" },
            { command: "test.lineMenu.unmark", title: "Unmark Line" },
            { command: "test.lineMenu.inner", title: "Inner" },
        ],
        submenus: [{ id: "lineMenuTest.more", label: "More" }],
        menus: {
            "editor/lineNumber/context": [
                { command: "test.lineMenu.third", when: "editorLineNumber == 3", group: "1_first@2" },
                { submenu: "lineMenuTest.more", group: "1_first@1" },
                { command: "test.lineMenu.unmark", when: "editorLineNumber in lineMenuTest.lines", group: "2_marks@2" },
                {
                    command: "test.lineMenu.mark",
                    when: "editorLineNumber not in lineMenuTest.lines",
                    group: "2_marks@1",
                },
            ],
            "lineMenuTest.more": [{ command: "test.lineMenu.inner" }],
        },
    },
};

interface ILast {
    readonly command: string;
    readonly argCount: number;
    readonly lineNumber: number;
    readonly isUri: boolean;
    readonly fsPath: string;
    readonly uri: string;
}

describe("ExtensionHost — editor/lineNumber/context", () => {
    it(
        "the manifest's items by editorLineNumber; the command gets { lineNumber, uri: vscode.Uri }",
        { timeout: 60_000 },
        async () => {
            const commands = new CommandRegistry();
            const contextKeys = new ContextKeyService();
            const harness = await createExtensionTestHarness({
                initialFile: { name: "notes.txt", content: "alpha\nbravo\ncharlie\ndelta\n" },
                extensions: [
                    {
                        id: EXT_ID,
                        manifest: MANIFEST,
                        mainPath: path.join(EXTENSION_FIXTURES_DIR, "lineNumberMenu.cjs"),
                        // As the registration from the manifest has them: the items' labels.
                        commandTitles: Object.fromEntries(
                            MANIFEST.contributes.commands.map(({ command, title }) => [command, title]),
                        ),
                        activationEvents: ["*"],
                    },
                ],
                commandRegistry: commands,
            });
            const setContext = new SetContextCommandContribution(commands, contextKeys);
            const registry = new MenuRegistry(commands, new KeybindingRegistry(), contextKeys, []);
            const shown: IContextMenuDelegate[] = [];
            const errors: string[] = [];
            const lineMenu = new EditorLineNumberContextMenu(
                harness.group,
                new MenuService(registry),
                {
                    showContextMenu: (delegate: IContextMenuDelegate) => shown.push(delegate),
                } as unknown as ContextMenuService,
                commands,
                {
                    show: (message: { message: string }) => {
                        errors.push(message.message);
                    },
                } as unknown as NotificationService,
            );
            const extensionMenus = registerExtensionMenus(
                [
                    {
                        id: EXT_ID,
                        manifest: MANIFEST as unknown as IExtensionManifest,
                        location: EXTENSION_FIXTURES_DIR,
                        isBuiltin: false,
                    },
                ],
                registry,
            );
            try {
                await waitUntil("the commands", () => commands.has("test.lineMenu.last"), 30_000);
                contextKeys.setRaw("lineMenuTest.lines", [2]);
                const [editor] = harness.group.getEditors();
                const notes = path.join(harness.tmpDir, "notes.txt");

                /** Right-clicks the number of the 0-based line and answers with the menu's labels. */
                const menuAt = (line: number): string[] => {
                    harness.app.render();
                    const { x, y } = editor.view.globalPosition;
                    // The padding's two columns, then the digit.
                    simulateClick(harness.app, x + 2, y + line, "right");
                    return labels(shown.at(-1)?.getEntries?.() ?? []);
                };
                const pick = async (label: string, entries = shown.at(-1)?.getEntries?.() ?? []): Promise<ILast> => {
                    const before = (await commands.execute("test.lineMenu.last")) as ILast | null;
                    const entry = entries.find(
                        (candidate) => candidate.type !== "separator" && candidate.label === label,
                    );
                    expect(entry, `"${label}" in ${labels(entries).join(", ")}`).toBeDefined();
                    (entry as MenuItemEntry).onSelect?.();
                    return vi.waitFor(
                        async () => {
                            expect(errors).toEqual([]);
                            const last = (await commands.execute("test.lineMenu.last")) as ILast;
                            expect(JSON.stringify(last)).not.toBe(JSON.stringify(before));
                            return last;
                        },
                        { timeout: 30_000, interval: 20 },
                    );
                };

                // Line 2 is marked at activation: Unmark there, Mark elsewhere; Third Only on line 3 only.
                expect(menuAt(0)).toEqual(["More", "-", "Mark Line"]);
                expect(menuAt(1)).toEqual(["More", "-", "Unmark Line"]);
                expect(menuAt(2)).toEqual(["More", "Third Only", "-", "Mark Line"]);

                expect(await pick("Third Only")).toEqual({
                    command: "third",
                    argCount: 1,
                    lineNumber: 3,
                    isUri: true,
                    fsPath: notes,
                    uri: editor.uri.toString(),
                });

                // Mark: setContext adds the line, its menu turns to Unmark.
                menuAt(3);
                expect((await pick("Mark Line")).lineNumber).toBe(4);
                await waitUntil("line 4 marked", () => menuAt(3).includes("Unmark Line"), 30_000);

                const more = (shown.at(-1)?.getEntries?.() ?? [])[0] as MenuSubmenuEntry;
                expect((await pick("Inner", more.entries as MenuEntry[])).isUri).toBe(true);
            } finally {
                extensionMenus.dispose();
                lineMenu.dispose();
                setContext.dispose();
                await harness.dispose();
            }
        },
    );
});

function labels(entries: readonly MenuEntry[]): string[] {
    return entries.map((entry) => (entry.type === "separator" ? "-" : entry.label));
}
