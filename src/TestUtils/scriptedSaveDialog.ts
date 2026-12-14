import { Uri } from "../vs/base/common/uri.ts";
import {
    type IFileDialogService,
    NULL_FILE_DIALOG_SERVICE,
} from "../vs/workbench/services/dialogs/browser/fileDialogService.ts";
import type { ISaveDialogOptions } from "../vs/workbench/services/dialogs/browser/simpleFileDialog.ts";

export interface IScriptedSaveDialog extends IFileDialogService {
    /** Each Save As shown: its options and what {@link scriptedSaveDialog}'s `active` said at that moment. */
    readonly shown: { readonly options: ISaveDialogOptions | undefined; readonly active: string | undefined }[];
    /** The answers of the next dialogs, in order: a path, or `undefined` for Escape (also when the queue is empty). */
    readonly answers: (string | undefined)[];
}

/** Save As answered from a queue, without a UI; `active` records what was in front when the dialog came up. */
export function scriptedSaveDialog(active: () => string | undefined = () => undefined): IScriptedSaveDialog {
    const shown: IScriptedSaveDialog["shown"] = [];
    const answers: (string | undefined)[] = [];
    return {
        shown,
        answers,
        showOpenDialog: (options) => NULL_FILE_DIALOG_SERVICE.showOpenDialog(options),
        showSaveDialog: (options) => {
            shown.push({ options, active: active() });
            const answer = answers.shift();
            return Promise.resolve(answer === undefined ? undefined : Uri.file(answer));
        },
    };
}
