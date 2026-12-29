import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { IPaste } from "../../../../editor/common/iWillPasteEvent.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import {
    CopyPasteController,
    type ICopyPasteEditor,
    type IPasteAsUi,
    type PastePreference,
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

    /** `null` without an active text editor; a side of a diff has none either. */
    private controller: CopyPasteController | null = null;

    public constructor(
        private readonly editors: IEditorService,
        private readonly languageFeatures: ILanguageFeaturesService,
        private readonly configuration: IConfigurationService,
        private readonly bulkEdits: IBulkEditService,
    ) {
        super();
        this.register(
            bindActiveEditor(editors, (editor, store) => {
                this.controller = editor === null ? null : store.add(this.createController(editor));
            }),
        );
    }

    private createController(editor: ICopyPasteEditor): CopyPasteController {
        const { configuration } = this;
        return new CopyPasteController(editor, {
            providers: this.languageFeatures.documentPasteEditProvider,
            isEnabled: () => configuration.get("editor.pasteAs.enabled", textResourceOverrides(editor)),
            preferences: () =>
                configuration.get("editor.pasteAs.preferences", textResourceOverrides(editor)) as readonly string[],
            applyEdit: (edit, label) => this.bulkEdits.applyWorkspaceEdit(edit, label),
        });
    }

    /** See {@link CopyPasteController.pasteAs}. */
    public pasteAs(paste: IPaste, ui: IPasteAsUi, preference?: PastePreference): Promise<void> {
        return this.withController((controller) => controller.pasteAs(paste, ui, preference));
    }

    public pasteAsText(paste: IPaste): Promise<void> {
        return this.withController((controller) => controller.pasteAsText(paste));
    }

    /** A side of a diff gets a controller for the time of the command. */
    private async withController(run: (controller: CopyPasteController) => Promise<void>): Promise<void> {
        if (this.controller !== null) return run(this.controller);
        const editor = this.editors.getActiveEditor();
        if (editor === null) return;
        const controller = this.createController(editor);
        try {
            await run(controller);
        } finally {
            controller.dispose();
        }
    }
}
