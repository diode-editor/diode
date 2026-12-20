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
import { formatSelectionAction } from "../../../contrib/format/browser/formatActions.ts";
import { type StatusBarService, StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";
import { EditorServiceDIToken } from "../../editor/common/editorService.ts";

// Format Selection over several selections through the real extension host subprocess (#1438).

function registerFormatSelection(harness: {
    commandRegistry: Parameters<typeof registerAction>[0];
    group: unknown;
    languageFeatures: ILanguageFeaturesService;
}): string[] {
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
    accessor.bind(IConfigurationServiceDIToken, () => createTestConfigurationService({}));
    accessor.bind(StatusBarServiceDIToken, () => statusBar);
    registerAction(harness.commandRegistry, new KeybindingRegistry(), accessor, formatSelectionAction);
    return notices;
}

async function withRangesHarness(
    content: string,
    body: (harness: Awaited<ReturnType<typeof createExtensionTestHarness>>, notices: string[]) => Promise<void>,
): Promise<void> {
    const harness = await createExtensionTestHarness({
        initialFile: { name: "doc.txt", content },
        extensions: [extensionFixture("test.rangesFormattingModes", "rangesFormattingModes.cjs")],
    });
    try {
        const notices = registerFormatSelection(harness);
        await settle();
        await body(harness, notices);
    } finally {
        await harness.dispose();
    }
}

describe("ExtensionHost — Format Selection over several selections (subprocess)", () => {
    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] a selection made right to left reaches the provider as a well-formed range", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness) => {
            const editor = harness.group.getActiveEditor()!;
            // Anchor after active on both: Shift+Left selections.
            editor.viewState.selections = [createSelection(0, 4, 0, 0), createSelection(2, 4, 2, 0)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(await harness.commandRegistry.execute("test.rangesCalls")).toEqual([
                [
                    [0, 0, 0, 4],
                    [2, 0, 2, 4],
                ],
            ]);
            expect(editor.getText()).toBe("a b\nkeep  this\nc d\n");
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] cursors on several lines without a selection format each cursor line", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness) => {
            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(0, 1, 0, 1), createSelection(2, 3, 2, 3)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(editor.getText()).toBe("a b\nkeep  this\nc d\n");
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] a selection inside another one leaves the outer range whole", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness) => {
            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(0, 0, 2, 4), createSelection(1, 0, 1, 2)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(await harness.commandRegistry.execute("test.rangesCalls")).toEqual([[[0, 0, 2, 4]]]);
            expect(editor.getText()).toBe("a b\nkeep this\nc d\n");
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] ranges after astral and CJK characters are in UTF-16 units, as in VS Code", async () => {
        await withRangesHarness("😀  x  y\n中  文\n", async (harness) => {
            const editor = harness.group.getActiveEditor()!;
            // From after the emoji (2 UTF-16 units) to the end of the line.
            editor.viewState.selections = [createSelection(0, 2, 0, 8), createSelection(1, 0, 1, 4)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(await harness.commandRegistry.execute("test.rangesCalls")).toEqual([
                [
                    [0, 2, 0, 8],
                    [1, 0, 1, 4],
                ],
            ]);
            expect(editor.getText()).toBe("😀 x y\n中 文\n");
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] a provider answering undefined changes nothing and says nothing", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness, notices) => {
            await harness.commandRegistry.execute("test.rangesMode", "undefined");
            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(0, 0, 0, 4), createSelection(2, 0, 2, 4)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(editor.getText()).toBe("a  b\nkeep  this\nc  d\n");
            expect(await harness.commandRegistry.execute("test.rangesCalls")).toHaveLength(1);
            expect(notices).toEqual([]);
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] a provider that throws leaves the text alone and does not fall back to the single-range method", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness, notices) => {
            await harness.commandRegistry.execute("test.rangesMode", "throw");
            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(0, 0, 0, 4), createSelection(2, 0, 2, 4)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            // The single-range method upper-cases: it must not run.
            expect(editor.getText()).toBe("a  b\nkeep  this\nc  d\n");
            expect(notices).toEqual([]);
        });
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] every cursor stays after formatting, as VS Code keeps the selections", async () => {
        await withRangesHarness("a  b\nkeep  this\nc  d\n", async (harness) => {
            const editor = harness.group.getActiveEditor()!;
            editor.viewState.selections = [createSelection(0, 0, 0, 0), createSelection(2, 0, 2, 0)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(editor.getText()).toBe("a b\nkeep  this\nc d\n");
            // VS Code applies the edits with FormattingEdit.execute: each cursor is carried through them, none dropped.
            expect(editor.viewState.selections).toEqual([createSelection(0, 0, 0, 0), createSelection(2, 0, 2, 0)]);
        });
    });
});
