import { describe, expect, it } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import { registerAction } from "../../../../platform/actions/common/commandAction.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { Container } from "../../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { formatDocumentAction, formatSelectionAction } from "../../../contrib/format/browser/formatActions.ts";
import { type StatusBarService, StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";
import { EditorServiceDIToken } from "../../editor/common/editorService.ts";

function registerFormatActions(
    harness: {
        commandRegistry: Parameters<typeof registerAction>[0];
        group: unknown;
        languageFeatures: ILanguageFeaturesService;
    },
    settings: Record<string, unknown> = {},
): string[] {
    const notices: string[] = [];
    const statusBar = {
        addEntry: (entry: { text: string }) => {
            notices.push(entry.text);
            return { dispose: () => undefined };
        },
    } as unknown as StatusBarService;
    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => harness.group as never);
    accessor.bind(LanguageFeaturesServiceDIToken, () => harness.languageFeatures);
    accessor.bind(IConfigurationServiceDIToken, () => createTestConfigurationService(settings));
    accessor.bind(StatusBarServiceDIToken, () => statusBar);
    const keybindings = new KeybindingRegistry();
    registerAction(harness.commandRegistry, keybindings, accessor, formatDocumentAction);
    registerAction(harness.commandRegistry, keybindings, accessor, formatSelectionAction);
    return notices;
}

describe("ExtensionHost — editor.action.formatDocument (subprocess)", () => {
    it.each(["test.formatterA", "test.formatterB"])(
        "[api:languages.registerDocumentFormattingEditProvider] editor.defaultFormatter %s picks that extension over the wire",
        async (chosen) => {
            const harness = await createExtensionTestHarness({
                initialFile: { name: "doc.txt", content: "text" },
                extensions: [
                    extensionFixture("test.formatterA", "namedFormatterA/extension.cjs"),
                    extensionFixture("test.formatterB", "namedFormatterB/extension.cjs"),
                ],
            });
            try {
                registerFormatActions(harness, { "editor.defaultFormatter": chosen });
                await settle();

                await harness.commandRegistry.execute("editor.action.formatDocument");
                await settle();

                expect(harness.group.getActiveEditor()?.getText()).toBe(`${chosen} text`);
            } finally {
                await harness.dispose();
            }
        },
    );

    it(
        "Format Document waits for a slow formatter and applies its edits, as upstream has no time limit here",
        { timeout: 30_000 },
        async () => {
            const harness = await createExtensionTestHarness({
                initialFile: { name: "doc.txt", content: "text" },
                extensions: [extensionFixture("test.slowFormatter", "slowFormatter.cjs")],
            });
            try {
                registerFormatActions(harness);
                await settle();

                await harness.commandRegistry.execute("editor.action.formatDocument");
                await settle();

                expect(harness.group.getActiveEditor()?.getText()).toBe("formatted text");
            } finally {
                await harness.dispose();
            }
        },
    );

    it("the command formats the document with the provider's edits, undo reverts in one step", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "alpha    beta\ngamma  delta" },
            extensions: [extensionFixture("test.providesFormatting", "providesFormatting.cjs")],
        });
        try {
            registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("editor.action.formatDocument");
            await settle();

            const editor = harness.group.getActiveEditor();
            expect(editor?.getText()).toBe("alpha beta\ngamma delta");

            editor?.undo();
            expect(editor?.getText()).toBe("alpha    beta\ngamma  delta");
        } finally {
            await harness.dispose();
        }
    });

    it("formatSelection touches only the selection (range provider)", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "alpha    beta\ngamma  delta" },
            extensions: [extensionFixture("test.providesFormatting", "providesFormatting.cjs")],
        });
        try {
            registerFormatActions(harness);
            await settle();

            harness.group.getActiveEditor()!.viewState.selections = [createSelection(1, 0, 1, 12)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe("alpha    beta\ngamma delta");
        } finally {
            await harness.dispose();
        }
    });

    it("[api:languages.registerDocumentRangeFormattingEditProvider] formatSelection formats every selection range by range, the text between stays", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "a  b\nkeep  this\nc  d\n" },
            extensions: [extensionFixture("test.providesFormatting", "providesFormatting.cjs")],
        });
        try {
            registerFormatActions(harness);
            await settle();

            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(2, 0, 2, 4), createSelection(0, 0, 0, 4)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(editor.getText()).toBe("a b\nkeep  this\nc d\n");
            // One undo step takes back both ranges.
            editor.undo();
            expect(editor.getText()).toBe("a  b\nkeep  this\nc  d\n");
        } finally {
            await harness.dispose();
        }
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] formatSelection sends every selection in one call", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "a  b\nkeep  this\nc  d\n" },
            extensions: [extensionFixture("test.providesRangesFormatting", "providesRangesFormatting.cjs")],
        });
        try {
            registerFormatActions(harness);
            await settle();

            const editor = harness.group.getActiveEditor()!;
            // The second selection is empty: the whole cursor line.
            editor.viewState.selections = [createSelection(2, 0, 2, 4), createSelection(0, 2, 0, 2)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(editor.getText()).toBe("a b\nkeep  this\nc d\n");
            expect(await harness.commandRegistry.execute("test.rangesCalls")).toEqual([
                [
                    [0, 0, 0, 4],
                    [2, 0, 2, 4],
                ],
            ]);
        } finally {
            await harness.dispose();
        }
    });

    it("executeCommand from the subprocess (the maptz.regionfolder path) resolves and formats", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "x    y" },
            extensions: [extensionFixture("test.providesFormatting", "providesFormatting.cjs")],
        });
        try {
            registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("test.invokeFormatDocument");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe("x y");
        } finally {
            await harness.dispose();
        }
    });

    it("without a provider: `no formatter` in the status bar, the buffer is untouched", async () => {
        const harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "x    y" },
            extensions: [extensionFixture("test.noop", "noopExtension.cjs")],
        });
        try {
            const notices = registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("editor.action.formatDocument");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe("x    y");
            expect(notices).toEqual(["No formatter for 'plaintext' installed"]);
        } finally {
            await harness.dispose();
        }
    });
});
