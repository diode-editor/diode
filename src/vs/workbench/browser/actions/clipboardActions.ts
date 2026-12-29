import { generateUuid } from "../../../base/common/uuid.ts";
import { isSelectionCollapsed, selectionToRange } from "../../../editor/common/core/iSelection.ts";
import { textResourceOverrides } from "../../../editor/common/services/textResourceOverrides.ts";
import type { ITextToCopy } from "../../../editor/common/viewModel/lineOperations.ts";
import type { IPaste } from "../../../editor/contrib/dropOrPasteInto/browser/copyPasteController.ts";
import type { CommandAction } from "../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../platform/actions/common/menuId.ts";
import { inMemoryClipboardMetadata } from "../../../platform/clipboard/common/clipboardMetadata.ts";
import { ClipboardDIToken } from "../../../platform/clipboard/common/iClipboard.ts";
import { IConfigurationServiceDIToken } from "../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { ServiceAccessor } from "../../../platform/instantiation/common/diContainer.ts";
import { parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../../services/notification/browser/notificationService.ts";

/** A document on disk refuses a text no string can hold (`DiskTextBuffer`); the user is told instead of the log. */
export const COPY_TOO_LARGE_MESSAGE = "The selection is too large to copy: it does not fit in memory. Select less.";

function isEmptySelectionClipboardEnabled(accessor: ServiceAccessor): boolean {
    return accessor
        .get(IConfigurationServiceDIToken)
        .get(
            "editor.emptySelectionClipboard",
            textResourceOverrides(accessor.get(EditorServiceDIToken).getActiveEditor()),
        );
}

/** `sourceRanges` are of the active editor (a diff has none), which hears about the copy while they still hold. */
async function writeCopy(
    accessor: ServiceAccessor,
    { text, isFromEmptySelection, sourceRanges }: ITextToCopy,
): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
    await accessor.get(ClipboardDIToken).writeText(text);
    const id = generateUuid();
    inMemoryClipboardMetadata.set(text, { id, isFromEmptySelection });
    editor?.notifyCopy({ id, sourceRanges });
}

export const clipboardCopyAction: CommandAction = {
    id: "editor.action.clipboardCopyAction",
    title: "Copy",
    keybinding: parseKeybinding("ctrl+c"),
    // Wider than Cut/Paste: copying from a read-only diff is allowed too.
    when: "textViewFocus",
    menus: [
        { menuId: MenuId.EditorContext, group: "9_cutcopypaste", order: 2 },
        { menuId: MenuId.MenubarEditMenu, group: "2_clipboard", order: 20 },
    ],
    async run(accessor) {
        // The pane, not the editor: works on the read-only side of a diff too.
        const pane = accessor.get(EditorServiceDIToken).getActivePane();
        if (!pane?.viewState) return;
        const { viewState } = pane;
        let text: string;
        try {
            // Not of viewState: the diff drops the placeholder lines of collapsed regions.
            text = joinSelectedTexts(pane.getSelectedTexts());
        } catch (error) {
            // Select All on a 2 GB document on disk: the text is refused up front (docs/arch/Editor.md).
            if (!(error instanceof RangeError)) throw error;
            accessor
                .get(NotificationServiceDIToken)
                .show({ severity: "warn", message: COPY_TOO_LARGE_MESSAGE, modal: false, items: [] });
            return;
        }
        if (text !== "") {
            const sourceRanges = viewState.selections
                .filter((selection) => !isSelectionCollapsed(selection))
                .map(selectionToRange);
            await writeCopy(accessor, { text, isFromEmptySelection: false, sourceRanges });
            return;
        }
        if (!isEmptySelectionClipboardEnabled(accessor)) return;
        // Empty cursors always carry their line with \n — the text is non-empty by construction.
        await writeCopy(accessor, viewState.getTextToCopy(true));
    },
};

/** Collapsed cursors are skipped: an empty line in the clipboard would be garbage. */
function joinSelectedTexts(texts: readonly string[]): string {
    return texts.filter((text) => text !== "").join("\n");
}

export const clipboardCutAction: CommandAction = {
    id: "editor.action.clipboardCutAction",
    title: "Cut",
    keybinding: parseKeybinding("ctrl+x"),
    when: "textInputFocus && !editorReadonly",
    menus: [
        { menuId: MenuId.EditorContext, group: "9_cutcopypaste", order: 1 },
        { menuId: MenuId.MenubarEditMenu, group: "2_clipboard", order: 10 },
    ],
    async run(accessor) {
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        if (!editor) return;
        const emptySelectionClipboard = isEmptySelectionClipboardEnabled(accessor);
        // One source for "what to copy" and "what to delete": empty cursors take and cut their whole line.
        const copy = editor.viewState.getTextToCopy(emptySelectionClipboard);
        if (copy.text === "") return;
        await writeCopy(accessor, copy);
        editor.pushUndo(editor.viewState.cutSelections(emptySelectionClipboard));
    },
};

/** `null` — the clipboard is empty. */
export async function readPaste(accessor: ServiceAccessor): Promise<IPaste | null> {
    const text = await accessor.get(ClipboardDIToken).readText();
    if (text === "") return null;
    // The metadata is valid only for the text of OUR last Copy/Cut — a foreign clipboard is pasted as is.
    const pasteOnNewLine =
        (inMemoryClipboardMetadata.get(text)?.isFromEmptySelection ?? false) &&
        isEmptySelectionClipboardEnabled(accessor);
    return { text, pasteOnNewLine };
}

export const clipboardPasteAction: CommandAction = {
    id: "editor.action.clipboardPasteAction",
    title: "Paste",
    keybinding: parseKeybinding("ctrl+v"),
    when: "textInputFocus && !editorReadonly",
    menus: [
        { menuId: MenuId.EditorContext, group: "9_cutcopypaste", order: 4 },
        { menuId: MenuId.MenubarEditMenu, group: "2_clipboard", order: 30 },
    ],
    async run(accessor) {
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        if (!editor) return;
        const paste = await readPaste(accessor);
        if (paste !== null) editor.paste(paste.text, paste.pasteOnNewLine);
    },
};
