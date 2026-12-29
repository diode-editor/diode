import { Disposable } from "../../../../base/common/lifecycle.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import {
    CopyPasteController,
    type IPaste,
    type IPasteAsUi,
    type IPastePreference,
} from "../../../../editor/contrib/dropOrPasteInto/browser/copyPasteController.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { bindActiveEditor } from "../../../services/editor/browser/activeEditorBinding.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import { WorkspaceEditServiceDIToken } from "../../bulkEdit/browser/workspaceEditService.ts";
import type { IBulkEditService } from "../../bulkEdit/common/iBulkEditService.ts";

export const CopyPasteServiceDIToken = token<CopyPasteService>("CopyPasteService");

/** Keeps one {@link CopyPasteController} on the active text editor. */
export class CopyPasteService extends Disposable {
    public static dependencies = [
        EditorServiceDIToken,
        LanguageFeaturesServiceDIToken,
        IConfigurationServiceDIToken,
        WorkspaceEditServiceDIToken,
    ] as const;

    /** `null` without an active text editor, a diff included. */
    private controller: CopyPasteController | null = null;

    public constructor(
        editors: IEditorService,
        languageFeatures: ILanguageFeaturesService,
        configuration: IConfigurationService,
        bulkEdits: IBulkEditService,
    ) {
        super();
        this.register(
            bindActiveEditor(editors, (editor, store) => {
                this.controller = null;
                if (editor === null) return;
                this.controller = store.add(
                    new CopyPasteController(editor, {
                        providers: languageFeatures.documentPasteEditProvider,
                        isEnabled: () => configuration.get("editor.pasteAs.enabled", textResourceOverrides(editor)),
                        preferences: () =>
                            configuration.get(
                                "editor.pasteAs.preferences",
                                textResourceOverrides(editor),
                            ) as readonly string[],
                        applyEdit: (edit, label) => bulkEdits.applyWorkspaceEdit(edit, label),
                    }),
                );
            }),
        );
    }

    /** See {@link CopyPasteController.pasteAs}. */
    public async pasteAs(paste: IPaste, ui: IPasteAsUi, preference?: IPastePreference): Promise<void> {
        await this.controller?.pasteAs(paste, ui, preference);
    }

    public async pasteAsText(paste: IPaste): Promise<void> {
        await this.controller?.pasteAsText(paste);
    }
}
