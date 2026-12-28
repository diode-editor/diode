import { LanguageConfigurationServiceDIToken } from "../../../editor/common/languages/iLanguageConfigurationService.ts";
import type { IResolvedLanguageConfiguration } from "../../../editor/common/languages/languageConfiguration.ts";
import type { IUndoElement } from "../../../editor/common/model/iUndoElement.ts";
import type { EditorViewState } from "../../../editor/common/viewModel/editorViewState.ts";
import type { ServiceAccessor } from "../../../platform/instantiation/common/diContainer.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";

/**
 * Edits the active editor by the configuration of its language, as one undo step. Loading is lazy: the first call per
 * language waits for the file read.
 */
export async function editWithLanguageConfiguration(
    accessor: ServiceAccessor,
    apply: (viewState: EditorViewState, language: IResolvedLanguageConfiguration) => IUndoElement | undefined,
): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
    if (editor === null) return;
    const document = editor.viewState.document;
    const versionBefore = document.versionId;

    const language = await accessor.get(LanguageConfigurationServiceDIToken).ensureLoaded(document.languageId);
    // While the configuration was being read from disk, the user could switch
    // tabs or keep typing — the command must apply to the
    // state it was invoked in, or not apply at all.
    if (editor.viewState.document !== document || document.versionId !== versionBefore) return;

    editor.pushUndo(apply(editor.viewState, language));
}
