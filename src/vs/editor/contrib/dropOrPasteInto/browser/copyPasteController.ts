import { CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { matchesMimeType } from "../../../../base/common/dataTransfer.ts";
import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Disposable, DisposableStore, type IDisposable } from "../../../../base/common/lifecycle.ts";
import { inMemoryClipboardMetadata } from "../../../../platform/clipboard/common/clipboardMetadata.ts";
import type { IRange } from "../../../common/core/iRange.ts";
import { type ISelection, selectionsEqual, selectionToRange } from "../../../common/core/iSelection.ts";
import type { ITextEdit } from "../../../common/core/iTextEdit.ts";
import type { IWillPasteEvent } from "../../../common/iWillPasteEvent.ts";
import type { ILanguageFeatureTarget, LanguageFeatureRegistry } from "../../../common/languageFeatureRegistry.ts";
import type {
    DataTransferEntries,
    DocumentPasteEdit,
    DocumentPasteEditProvider,
    IDocumentPasteEditsRequest,
} from "../../../common/languages/iDocumentPasteEditSource.ts";
import type { BulkEdit } from "../../../common/languages/workspaceEdit.ts";
import type { IUndoElement } from "../../../common/model/iUndoElement.ts";
import { TrackedRangeStickiness } from "../../../common/model/trackedDecorations.ts";
import { computePasteEdits, type EditorViewState } from "../../../common/viewModel/editorViewState.ts";

import { createCombinedWorkspaceEdit, sortEditsByYieldTo } from "./edit.ts";

/** What the controller needs of a text editor pane. */
export interface ICopyPasteEditor extends ILanguageFeatureTarget {
    readonly viewState: EditorViewState;
    readonly readOnly: boolean;
    onWillPaste(listener: (event: IWillPasteEvent) => void): IDisposable;
    onDidChangeCursorPosition(listener: () => void): IDisposable;
    pushUndo(element: IUndoElement | undefined): void;
    applyExternalEdits(edits: readonly ITextEdit[], label: string): void;
}

export interface ICopyPasteOptions {
    readonly providers: LanguageFeatureRegistry<DocumentPasteEditProvider>;
    /** `editor.pasteAs.enabled`. */
    isEnabled(): boolean;
    /** One undo step in this editor; `false` — nothing was applied. */
    applyEdit(edit: BulkEdit, label: string): Promise<boolean>;
}

/** Typing at a caret goes after the paste it is still waiting for. */
const PASTE_TARGET = {
    description: "paste-target",
    stickiness: TrackedRangeStickiness.GrowsOnlyWhenTypingBefore,
};

/** Upstream's built-in `DefaultTextPasteOrDropEditProvider`: the last to be asked, but an edit may yield to it. */
const PLAIN_TEXT = { kind: "text.plain" };

/** `vscode-editor-data` as upstream's `ClipboardStoredMetadata`; absent for text copied elsewhere, as there. */
function createDataTransfer(text: string): DataTransferEntries {
    const metadata = inMemoryClipboardMetadata.get(text);
    if (metadata === null) return [["text/plain", text]];
    const { isFromEmptySelection } = metadata;
    const editorData = { version: 1, isFromEmptySelection, multicursorText: null, mode: null };
    return [
        ["text/plain", text],
        ["vscode-editor-data", JSON.stringify(editorData)],
    ];
}

/**
 * Port of upstream `CopyPasteController` (paste only) for the active editor: extensions may replace a paste.
 *
 * Deviations: an edit or a cursor move while the providers think drops the paste upstream; here the plain text goes in
 * where it was asked for. So does a failure of the resolve. Without upstream's inline progress ("Running paste
 * handlers… Click to cancel") the same edit or cursor move is the way to give up on a slow provider.
 */
export class CopyPasteController extends Disposable {
    private current: PasteOperation | null = null;

    public constructor(
        private readonly editor: ICopyPasteEditor,
        private readonly options: ICopyPasteOptions,
    ) {
        super();
        this.register(
            editor.onWillPaste((event) => {
                this.handlePaste(event);
            }),
        );
        this.register({
            dispose: () => {
                this.current?.pastePlainText();
            },
        });
    }

    private handlePaste(event: IWillPasteEvent): void {
        // The earlier paste goes in first.
        this.current?.pastePlainText();
        const { editor, options } = this;
        if (editor.readOnly || !options.isEnabled()) return;
        const candidates = options.providers.ordered(editor);
        if (candidates.length === 0) return;
        const dataTransfer = createDataTransfer(event.text);
        const mimeTypes = dataTransfer.map(([mimeType]) => mimeType);
        const providers = candidates.filter((provider) =>
            provider.pasteMimeTypes.some((pattern) => matchesMimeType(pattern, mimeTypes)),
        );
        if (providers.length === 0) return;
        event.setHandled();
        // Not kept past its end: it holds the text.
        this.current = new PasteOperation(editor, options, event, providers, dataTransfer, () => {
            this.current = null;
        });
        void this.current.run();
    }
}

/** One paste the providers were asked about; ends once: with an edit of theirs or with the plain text. */
class PasteOperation {
    private readonly store = new DisposableStore();
    private readonly cancellation = new CancellationTokenSource();
    private readonly selections: readonly ISelection[];
    private readonly ranges: readonly IRange[];
    private readonly versionId: number;
    /** Where the paste goes if the text changes meanwhile. */
    private readonly targets: readonly { readonly id: string; readonly replacedText: string }[];

    public constructor(
        private readonly editor: ICopyPasteEditor,
        private readonly options: ICopyPasteOptions,
        private readonly event: IWillPasteEvent,
        private readonly providers: readonly DocumentPasteEditProvider[],
        private readonly dataTransfer: DataTransferEntries,
        private readonly onEnd: () => void,
    ) {
        const { document, selections } = editor.viewState;
        this.selections = selections;
        this.versionId = document.versionId;
        this.ranges = selections.map(selectionToRange);
        const ids = document.deltaDecorations(
            [],
            this.ranges.map((range) => ({ range, options: PASTE_TARGET })),
        );
        this.targets = ids.map((id, i) => ({ id, replacedText: document.getTextInRange(this.ranges[i]) }));
        const giveUp = (): void => {
            // Not in the middle of the edit or of the cursor move that is being reported.
            queueMicrotask(() => {
                if (this.isStateChanged()) this.pastePlainText();
            });
        };
        this.store.add(editor.onDidChangeCursorPosition(giveUp));
        this.store.add(document.onDidChangeModelContent(giveUp));
    }

    /** Upstream `doPasteInline`. */
    public async run(): Promise<void> {
        const { editor, options, ranges } = this;
        const resource = editor.uri.toString();
        const request: IDocumentPasteEditsRequest = {
            uri: resource,
            languageId: editor.languageId,
            versionId: this.versionId,
            ranges,
            dataTransfer: this.dataTransfer,
        };
        const answers = new DisposableStore();
        try {
            const lists = await Promise.all(this.providers.map((provider) => this.ask(provider, request, answers)));
            if (this.isOver()) return;
            const [first] = sortEditsByYieldTo<IProvidedEdit | typeof PLAIN_TEXT>([...lists.flat(), PLAIN_TEXT]);
            const edit = first === PLAIN_TEXT ? null : await this.resolve(first as IProvidedEdit);
            if (this.isOver()) return;
            if (edit !== null) {
                const combined = createCombinedWorkspaceEdit(resource, ranges, edit);
                this.finish();
                // An edit of nothing is an answer too: the provider took the paste over.
                if (combined.length === 0 || (await options.applyEdit(combined, edit.title))) return;
            }
            this.pasteAtSelections();
        } finally {
            answers.dispose();
        }
    }

    private async ask(
        provider: DocumentPasteEditProvider,
        request: IDocumentPasteEditsRequest,
        answers: DisposableStore,
    ): Promise<readonly IProvidedEdit[]> {
        const list = await this.orNull(() => provider.provideDocumentPasteEdits(request, this.cancellation.token));
        if (list === null) return [];
        answers.add(list);
        return list.edits.map((edit) => ({ kind: edit.kind, yieldTo: edit.yieldTo, edit, provider }));
    }

    private async resolve({ edit, provider }: IProvidedEdit): Promise<DocumentPasteEdit | null> {
        return this.orNull(
            async () => (await provider.resolveDocumentPasteEdit?.(edit, this.cancellation.token)) ?? edit,
        );
    }

    /** `null` for a failure: a paste survives its providers. */
    private async orNull<T>(call: () => Promise<T | null>): Promise<T | null> {
        try {
            return await call();
        } catch (error) {
            // Once the paste is over, the rejection is its own cancellation.
            if (!this.isOver()) onUnexpectedError(error);
            return null;
        }
    }

    /** The end without the providers, unless the paste is over already. */
    public pastePlainText(): void {
        if (this.isOver()) return;
        if (this.isStateChanged()) this.pasteAtTargets();
        else this.pasteAtSelections();
    }

    private isOver(): boolean {
        return this.store.isDisposed;
    }

    private isStateChanged(): boolean {
        const { document, selections } = this.editor.viewState;
        return document.versionId !== this.versionId || !selectionsEqual(selections, this.selections);
    }

    /** The paste as it would have been without providers. */
    private pasteAtSelections(): void {
        const { text, pasteOnNewLine } = this.event;
        this.finish();
        this.editor.pushUndo(this.editor.viewState.pasteText(text, pasteOnNewLine));
    }

    /** The carets have left: they stay with their text, and the paste goes where it was asked for. */
    private pasteAtTargets(): void {
        const { document } = this.editor.viewState;
        const ranges = this.targets.flatMap(({ id, replacedText }): IRange[] => {
            const range = document.getDecorationRange(id);
            if (range === null) return [];
            // A selection already typed over is not there to be replaced.
            return document.getTextInRange(range) === replacedText
                ? [range]
                : [{ start: range.start, end: range.start }];
        });
        this.finish();
        const { text, pasteOnNewLine } = this.event;
        this.editor.applyExternalEdits(computePasteEdits(ranges, text, pasteOnNewLine), "paste");
    }

    private finish(): void {
        // An edit that could not be applied: the next paste may be pending by now.
        if (this.isOver()) return;
        this.onEnd();
        this.store.dispose();
        this.cancellation.cancel();
        this.editor.viewState.document.deltaDecorations(
            this.targets.map(({ id }) => id),
            [],
        );
    }
}

interface IProvidedEdit extends Pick<DocumentPasteEdit, "kind" | "yieldTo"> {
    readonly edit: DocumentPasteEdit;
    readonly provider: DocumentPasteEditProvider;
}
