import { assertReturnsDefined } from "../../../../base/common/assert.ts";
import { CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { matchesMimeType } from "../../../../base/common/dataTransfer.ts";
import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Event } from "../../../../base/common/event.ts";
import { Disposable, DisposableStore, type IDisposable } from "../../../../base/common/lifecycle.ts";
import {
    type IClipboardTextMetadata,
    inMemoryClipboardMetadata,
} from "../../../../platform/clipboard/common/clipboardMetadata.ts";
import type { IRange } from "../../../common/core/iRange.ts";
import { type ISelection, selectionsEqual, selectionToRange } from "../../../common/core/iSelection.ts";
import type { ITextEdit } from "../../../common/core/iTextEdit.ts";
import type { IDidCopyEvent } from "../../../common/iDidCopyEvent.ts";
import type { IWillPasteEvent } from "../../../common/iWillPasteEvent.ts";
import type { ILanguageFeatureTarget, LanguageFeatureRegistry } from "../../../common/languageFeatureRegistry.ts";
import type {
    DataTransferEntries,
    DocumentPasteEdit,
    DocumentPasteEditProvider,
    IDocumentPasteEditsRequest,
    IDocumentPasteRequest,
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
    /** A cut too, before its edit. */
    onDidCopy(listener: (event: IDidCopyEvent) => void): IDisposable;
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
function createDataTransfer(text: string, metadata: IClipboardTextMetadata | null): DataTransferEntries {
    if (metadata === null) return [["text/plain", text]];
    const { id, isFromEmptySelection } = metadata;
    const editorData = { version: 1, id, isFromEmptySelection, multicursorText: null, mode: null };
    return [
        ["text/plain", text],
        ["vscode-editor-data", JSON.stringify(editorData)],
    ];
}

function matchesAny(patterns: readonly string[], mimeTypes: readonly string[]): boolean {
    return patterns.some((pattern) => matchesMimeType(pattern, mimeTypes));
}

function createRequest(editor: ICopyPasteEditor, ranges: readonly IRange[]): IDocumentPasteRequest {
    const { versionId } = editor.viewState.document;
    return { uri: editor.uri.toString(), languageId: editor.languageId, versionId, ranges };
}

/** `null` for a failure: a copy and a paste survive their providers. `isOver`: the rejection is a cancellation. */
async function orNull<T>(answer: Promise<T | null>, isOver: () => boolean): Promise<T | null> {
    try {
        return await answer;
    } catch (error) {
        if (!isOver()) onUnexpectedError(error);
        return null;
    }
}

/** What the providers are preparing for a paste of the copy `id`. */
interface ICopyOperation {
    readonly id: string;
    /** By priority. */
    readonly prepared: readonly {
        readonly mimeTypes: readonly string[];
        readonly data: Promise<DataTransferEntries | null>;
    }[];
}

/**
 * Port of upstream `CopyPasteController` for the active editor: extensions may replace a paste.
 *
 * Deviations: an edit or a cursor move while the providers think drops the paste upstream; here the plain text goes in
 * where it was asked for. So does a failure of the resolve. Without upstream's inline progress ("Running paste
 * handlers… Click to cancel") the same edit or cursor move is the way to give up on a slow provider.
 */
export class CopyPasteController extends Disposable {
    /** One for all editors, as the clipboard. */
    private static currentCopy: ICopyOperation | undefined;
    private current: PasteOperation | null = null;

    public constructor(
        private readonly editor: ICopyPasteEditor,
        private readonly options: ICopyPasteOptions,
    ) {
        super();
        this.register(
            editor.onDidCopy((event) => {
                this.handleCopy(event);
            }),
        );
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

    private handleCopy({ id, sourceRanges }: IDidCopyEvent): void {
        const { editor, options } = this;
        if (!options.isEnabled()) return;
        const request = createRequest(editor, sourceRanges);
        const cancellation = new CancellationTokenSource();
        const { token } = cancellation;
        // The next copy may be made where no controller hears of it, as in a diff.
        Event.once(inMemoryClipboardMetadata.onDidSet)(() => {
            cancellation.cancel();
            CopyPasteController.currentCopy = undefined;
        });
        const prepared = options.providers.ordered(editor).flatMap((provider) => {
            const answer = provider.prepareDocumentPaste?.(request, token);
            if (answer === undefined) return [];
            const data = orNull(answer, () => token.isCancellationRequested);
            return { mimeTypes: provider.copyMimeTypes ?? [], data };
        });
        CopyPasteController.currentCopy = { id, prepared };
    }

    private handlePaste(event: IWillPasteEvent): void {
        // The earlier paste goes in first.
        this.current?.pastePlainText();
        const { editor, options } = this;
        if (editor.readOnly || !options.isEnabled()) return;
        const registered = options.providers.ordered(editor);
        if (registered.length === 0) return;
        const metadata = inMemoryClipboardMetadata.get(event.text);
        const dataTransfer = createDataTransfer(event.text, metadata);
        const { currentCopy } = CopyPasteController;
        const prepared = currentCopy !== undefined && currentCopy.id === metadata?.id ? currentCopy.prepared : [];
        const mimeTypes = [
            ...dataTransfer.map(([mimeType]) => mimeType),
            ...prepared.flatMap((entry) => entry.mimeTypes),
        ];
        const providers = registered.filter(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, mimeTypes));
        if (providers.length === 0) return;
        event.setHandled();
        const wanted = prepared.filter((entry) =>
            providers.some(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, entry.mimeTypes)),
        );
        const copied = wanted.map(({ data }) => data);
        this.current = new PasteOperation(editor, options, event, providers, dataTransfer, copied);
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
        private dataTransfer: DataTransferEntries,
        private readonly copied: readonly Promise<DataTransferEntries | null>[],
    ) {
        const { document, selections } = editor.viewState;
        this.selections = selections;
        this.versionId = document.versionId;
        this.ranges = selections.map(selectionToRange);
        const ids = document.deltaDecorations(
            // Stryker disable next-line ArrayDeclaration: deltaDecorations ignores an id it does not hold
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
        const target = createRequest(editor, ranges);
        const answers = new DisposableStore();
        try {
            if (this.copied.length > 0) await this.mergeInDataFromCopy();
            if (this.isOver()) return;
            const { dataTransfer } = this;
            const mimeTypes = dataTransfer.map(([mimeType]) => mimeType);
            const providers = this.providers.filter(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, mimeTypes));
            const request = { ...target, dataTransfer };
            const lists = await Promise.all(providers.map((provider) => this.ask(provider, request, answers)));
            if (this.isOver()) return;
            const [first] = sortEditsByYieldTo<IProvidedEdit | typeof PLAIN_TEXT>([...lists.flat(), PLAIN_TEXT]);
            const edit = first === PLAIN_TEXT ? null : await this.resolve(first as IProvidedEdit);
            if (this.isOver()) return;
            if (edit !== null) {
                const combined = createCombinedWorkspaceEdit(target.uri, ranges, edit);
                this.finish();
                // An edit of nothing is an answer too: the provider took the paste over.
                if (combined.length === 0 || (await options.applyEdit(combined, edit.title))) return;
            }
            this.pasteAtSelections();
        } finally {
            answers.dispose();
        }
    }

    /** Upstream `mergeInDataFromCopy`: an item of a provider with a higher priority wins. */
    private async mergeInDataFromCopy(): Promise<void> {
        const copied = await Promise.all(this.copied);
        // The text stays first: a map keeps the place of a replaced key.
        const merged = new Map(this.dataTransfer.map((entry) => [entry[0], entry]));
        for (const entry of copied.reverse().flatMap((entries) => entries ?? [])) merged.set(entry[0], entry);
        this.dataTransfer = [...merged.values()];
    }

    private async ask(
        provider: DocumentPasteEditProvider,
        request: IDocumentPasteEditsRequest,
        answers: DisposableStore,
    ): Promise<readonly IProvidedEdit[]> {
        const list = await this.orNull(provider.provideDocumentPasteEdits(request, this.cancellation.token));
        if (list === null) return [];
        answers.add(list);
        return list.edits.map((edit) => ({ kind: edit.kind, yieldTo: edit.yieldTo, edit, provider }));
    }

    private async resolve({ edit, provider }: IProvidedEdit): Promise<DocumentPasteEdit | null> {
        if (provider.resolveDocumentPasteEdit === undefined) return edit;
        return this.orNull(provider.resolveDocumentPasteEdit(edit, this.cancellation.token));
    }

    private orNull<T>(answer: Promise<T | null>): Promise<T | null> {
        return orNull(answer, () => this.isOver());
    }

    /** Upstream `applyDefaultPasteHandler`: a provider may have replaced the text on copy. */
    private get text(): string {
        return this.dataTransfer[0][1];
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
        this.finish();
        this.editor.pushUndo(this.editor.viewState.pasteText(this.text, this.event.pasteOnNewLine));
    }

    /** The carets have left: they stay with their text, and the paste goes where it was asked for. */
    private pasteAtTargets(): void {
        const { document } = this.editor.viewState;
        const ranges = this.targets.map(({ id, replacedText }): IRange => {
            const range = assertReturnsDefined(document.getDecorationRange(id));
            // A selection already typed over is not there to be replaced.
            return document.getTextInRange(range) === replacedText ? range : { start: range.start, end: range.start };
        });
        this.finish();
        this.editor.applyExternalEdits(computePasteEdits(ranges, this.text, this.event.pasteOnNewLine), "paste");
    }

    private finish(): void {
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
