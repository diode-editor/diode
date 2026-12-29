import type {
    IPasteAsUi,
    PastePreference,
} from "../../../../editor/contrib/dropOrPasteInto/browser/copyPasteController.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { readPaste } from "../../../browser/actions/clipboardActions.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { pickOne } from "../../../browser/parts/quickinput/quickPickFlow.ts";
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

function toPreference(args: unknown): PastePreference | undefined {
    const { kind, preferences } = (args ?? {}) as IPasteAsArgs;
    if (typeof kind === "string") return { kind };
    if (Array.isArray(preferences)) return { preferences: preferences.map(String) };
    return undefined;
}

function createUi(accessor: ServiceAccessor): IPasteAsUi {
    const quickInput = accessor.get(QuickInputServiceDIToken);
    const statusBar = accessor.get(StatusBarServiceDIToken);
    const commands = accessor.get(CommandRegistryDIToken);
    return {
        async pick(edits) {
            const items = edits.map((edit) => ({ label: edit.title, description: edit.kind, edit }));
            const configure = { label: "Configure preferred paste action...", separatorLabel: "", edit: undefined };
            const picked = await pickOne(quickInput, {
                placeholder: "Select Paste Action",
                items: [...items, configure],
            });
            if (picked === configure) {
                void commands.execute("workbench.action.openSettingsJson", {
                    revealSetting: { key: "editor.pasteAs.preferences", edit: true },
                });
            }
            return picked?.edit;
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
