import type { DocumentPasteEdit } from "../../../../editor/common/languages/iDocumentPasteEditSource.ts";
import type {
    IPasteAsUi,
    IPastePreference,
} from "../../../../editor/contrib/dropOrPasteInto/browser/copyPasteController.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { readPaste } from "../../../browser/actions/clipboardActions.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";
import { showTransientNotice } from "../../../services/statusbar/common/transientNotice.ts";

import { CopyPasteServiceDIToken } from "./copyPasteService.ts";

/** The arguments of `editor.action.pasteAs`, from a user's keybindings.json or an extension; either of the two. */
interface IPasteAsArgs {
    /**
     * The kind of the paste edit to try pasting with. If there are no edits of this kind, the editor will show an error
     * message.
     */
    readonly kind?: unknown;
    /** List of preferred paste edit kind to try applying. The first edit matching the preferences will be applied. */
    readonly preferences?: unknown;
}

function toPreference(args: unknown): IPastePreference | undefined {
    const { kind, preferences } = (args ?? {}) as IPasteAsArgs;
    if (typeof kind === "string") return { kinds: [kind], only: kind };
    if (Array.isArray(preferences)) return { kinds: preferences.map(String) };
    return undefined;
}

function createUi(accessor: ServiceAccessor): IPasteAsUi {
    const quickInput = accessor.get(QuickInputServiceDIToken);
    const statusBar = accessor.get(StatusBarServiceDIToken);
    const commands = accessor.get(CommandRegistryDIToken);
    return {
        async pick(edits: readonly DocumentPasteEdit[]) {
            const items = edits.map(({ title, kind }) => ({ label: title, description: kind }));
            const configure = { label: "Configure preferred paste action...", separatorLabel: "" };
            const picked = await quickInput.quickPick({
                placeholder: "Select Paste Action",
                items: [...items, configure],
            });
            if (picked === configure) {
                void commands.execute("workbench.action.openSettingsJson", {
                    revealSetting: { key: "editor.pasteAs.preferences", edit: true },
                });
            }
            return edits.find((_edit, index) => items[index] === picked);
        },
        notify(message) {
            showTransientNotice(statusBar, "pasteAs.notice", message);
        },
    };
}

export const pasteAsAction: CommandAction = {
    id: "editor.action.pasteAs",
    title: "Paste As...",
    when: "textInputFocus && !editorReadonly",
    async run(accessor, args) {
        const paste = await readPaste(accessor);
        if (paste === null) return;
        await accessor.get(CopyPasteServiceDIToken).pasteAs(paste, createUi(accessor), toPreference(args));
    },
};

export const pasteAsTextAction: CommandAction = {
    id: "editor.action.pasteAsText",
    title: "Paste as Text",
    when: "textInputFocus && !editorReadonly",
    async run(accessor) {
        const paste = await readPaste(accessor);
        if (paste !== null) await accessor.get(CopyPasteServiceDIToken).pasteAsText(paste);
    },
};

export const PASTE_AS_ACTIONS: readonly CommandAction[] = [pasteAsAction, pasteAsTextAction];
