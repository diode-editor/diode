import { Disposable } from "../../../../base/common/lifecycle.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import { CopyPasteController } from "../../../../editor/contrib/dropOrPasteInto/browser/copyPasteController.ts";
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

    public constructor(
        editors: IEditorService,
        languageFeatures: ILanguageFeaturesService,
        configuration: IConfigurationService,
        bulkEdits: IBulkEditService,
    ) {
        super();
        this.register(
            bindActiveEditor(editors, (editor, store) => {
                if (editor === null) return;
                store.add(
                    new CopyPasteController(editor, {
                        providers: languageFeatures.documentPasteEditProvider,
                        isEnabled: () => configuration.get("editor.pasteAs.enabled", textResourceOverrides(editor)),
                        applyEdit: (edit, label) => bulkEdits.applyWorkspaceEdit(edit, label),
                    }),
                );
            }),
        );
    }
}
