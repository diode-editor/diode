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
import type { IPaste, IWillPasteEvent } from "../../../common/iWillPasteEvent.ts";
import type { ILanguageFeatureTarget, LanguageFeatureRegistry } from "../../../common/languageFeatureRegistry.ts";
import {
    type DataTransferEntries,
    type DocumentPasteEdit,
    type DocumentPasteEditProvider,
    DocumentPasteTriggerKind,
    type IDocumentPasteEditsRequest,
    type IDocumentPasteRequest,
} from "../../../common/languages/iDocumentPasteEditSource.ts";
import type { BulkEdit } from "../../../common/languages/workspaceEdit.ts";
import type { IUndoElement } from "../../../common/model/iUndoElement.ts";
import { TrackedRangeStickiness } from "../../../common/model/trackedDecorations.ts";
import { computePasteEdits, type EditorViewState } from "../../../common/viewModel/editorViewState.ts";

import { createCombinedWorkspaceEdit, kindContains, sortEditsByYieldTo } from "./edit.ts";

/** What the controller needs of a text editor pane. */
export interface ICopyPasteEditor extends ILanguageFeatureTarget {
    readonly viewState: EditorViewState;
    readonly readOnly: boolean;
    focusEditor(): void;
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
    /** `editor.pasteAs.preferences`. */
    preferences(): readonly string[];
    /** One undo step in this editor; `false` — nothing was applied. */
    applyEdit(edit: BulkEdit, label: string): Promise<boolean>;
}

/** The edits a "Paste As..." is to choose from without asking the user; the providers hear only of the one `kind`. */
export type PastePreference = { readonly kind: string } | { readonly preferences: readonly string[] };

export interface IPasteAsUi {
    /** `undefined` — the user chose nothing. */
    pick(edits: readonly DocumentPasteEdit[]): Promise<DocumentPasteEdit | undefined>;
    notify(message: string): void;
}

/** Typing at a caret goes after the paste it is still waiting for. */
const PASTE_TARGET = {
    description: "paste-target",
    stickiness: TrackedRangeStickiness.GrowsOnlyWhenTypingBefore,
};

/**
 * Upstream's built-in `DefaultTextPasteOrDropEditProvider`: the last to be asked, but an edit may yield to it. Its edit
 * goes in as an ordinary paste, see {@link PasteOperation.apply}.
 */
const PLAIN_TEXT_PROVIDER: DocumentPasteEditProvider = {
    copyMimeTypes: [],
    pasteMimeTypes: ["text/plain"],
    providedPasteEditKinds: ["text.plain"],
    provideDocumentPasteEdits: ({ dataTransfer }) =>
        Promise.resolve({
            edits: [{ title: "Insert Plain Text", kind: "text.plain", insertText: dataTransfer[0][1] }],
            dispose: () => undefined,
        }),
};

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
                this.current?.giveUp();
            },
        });
    }

    /**
     * Upstream `pasteAs`, also with `editor.pasteAs.enabled` off. Without a preference the user picks one of the edits;
     * with it the first one that fits goes in.
     */
    public pasteAs(paste: IPaste, ui: IPasteAsUi, preference?: PastePreference): Promise<void> {
        const providers = [...this.options.providers.ordered(this.editor), PLAIN_TEXT_PROVIDER];
        if (preference === undefined) return this.runPasteAs(paste, providers, (edits) => ui.pick(edits));
        const only = "kind" in preference ? preference.kind : undefined;
        const kinds = "kind" in preference ? [preference.kind] : preference.preferences;
        const fits = (kind: string): boolean => kinds.some((wanted) => kindContains(wanted, kind));
        const pick: PickPasteEdit = (edits) => {
            const edit = edits.find(({ kind }) => fits(kind));
            if (edit === undefined) ui.notify(`No paste edits for '${kinds.join(", ") || "empty"}' found`);
            return Promise.resolve(edit);
        };
        const fitting = providers.filter(({ providedPasteEditKinds }) => providedPasteEditKinds.some(fits));
        return this.runPasteAs(paste, fitting, pick, only);
    }

    /** Upstream "Paste as Text": the providers of extensions are not asked. */
    public pasteAsText(paste: IPaste): Promise<void> {
        return this.runPasteAs(paste, [PLAIN_TEXT_PROVIDER], ([edit]) => Promise.resolve(edit));
    }

    private async runPasteAs(
        paste: IPaste,
        providers: readonly DocumentPasteEditProvider[],
        pick: PickPasteEdit,
        only?: string,
    ): Promise<void> {
        // The command may come from anywhere: the typing goes on after the paste.
        this.editor.focusEditor();
        this.current?.giveUp();
        if (this.editor.readOnly) return;
        const plan = this.plan(paste, providers, { triggerKind: DocumentPasteTriggerKind.PasteAs, only });
        await this.start(new PasteAsOperation(this.editor, this.options, plan, pick));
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
        });
        const prepared = options.providers.ordered(editor).flatMap((provider) => {
            if (provider.prepareDocumentPaste === undefined) return [];
            const answer = provider.prepareDocumentPaste(request, token);
            return { mimeTypes: provider.copyMimeTypes, data: orNull(answer, () => token.isCancellationRequested) };
        });
        CopyPasteController.currentCopy = { id, prepared };
    }

    private handlePaste(event: IWillPasteEvent): void {
        // The earlier paste goes in first.
        this.current?.giveUp();
        const { editor, options } = this;
        if (editor.readOnly || !options.isEnabled()) return;
        const registered = options.providers.ordered(editor);
        if (registered.length === 0) return;
        const context = { triggerKind: DocumentPasteTriggerKind.Automatic };
        const plan = this.plan(event, [...registered, PLAIN_TEXT_PROVIDER], context);
        // Only the plain text is left.
        if (plan.providers.length === 1) return;
        event.setHandled();
        void this.start(new AutomaticPasteOperation(editor, options, plan));
    }

    private async start(operation: PasteOperation): Promise<void> {
        this.current = operation;
        await operation.run();
        // It may hold a large text.
        if (this.current === operation) this.current = null;
    }

    private plan(paste: IPaste, candidates: readonly DocumentPasteEditProvider[], context: PasteContext): IPastePlan {
        const metadata = inMemoryClipboardMetadata.get(paste.text);
        const dataTransfer = createDataTransfer(paste.text, metadata);
        const { currentCopy } = CopyPasteController;
        const prepared = currentCopy !== undefined && currentCopy.id === metadata?.id ? currentCopy.prepared : [];
        const mimeTypes = [
            ...dataTransfer.map(([mimeType]) => mimeType),
            ...prepared.flatMap((entry) => entry.mimeTypes),
        ];
        const providers = candidates.filter(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, mimeTypes));
        const wanted = prepared.filter((entry) =>
            providers.some(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, entry.mimeTypes)),
        );
        return { paste, context, providers, dataTransfer, copied: wanted.map(({ data }) => data) };
    }
}

type PickPasteEdit = (edits: readonly DocumentPasteEdit[]) => Promise<DocumentPasteEdit | undefined>;

type PasteContext = Pick<IDocumentPasteEditsRequest, "triggerKind" | "only">;

interface IPastePlan {
    readonly paste: IPaste;
    readonly context: PasteContext;
    readonly providers: readonly DocumentPasteEditProvider[];
    readonly dataTransfer: DataTransferEntries;
    /** What the copy has prepared for these providers. */
    readonly copied: readonly Promise<DataTransferEntries | null>[];
}

/** One paste the providers were asked about; ends once. */
abstract class PasteOperation {
    private readonly store = new DisposableStore();
    private readonly cancellation = new CancellationTokenSource();
    private readonly selections: readonly ISelection[];
    protected readonly ranges: readonly IRange[];
    private readonly versionId: number;
    private dataTransfer: DataTransferEntries;

    public constructor(
        protected readonly editor: ICopyPasteEditor,
        protected readonly options: ICopyPasteOptions,
        protected readonly plan: IPastePlan,
    ) {
        const { document, selections } = editor.viewState;
        this.dataTransfer = plan.dataTransfer;
        this.selections = selections;
        this.versionId = document.versionId;
        this.ranges = selections.map(selectionToRange);
        const giveUp = (): void => {
            // Not in the middle of the edit or of the cursor move that is being reported.
            queueMicrotask(() => {
                if (this.isStateChanged()) this.giveUp();
            });
        };
        this.store.add(editor.onDidChangeCursorPosition(giveUp));
        this.store.add(document.onDidChangeModelContent(giveUp));
    }

    /** The end without the providers, unless the paste is over already. */
    public abstract giveUp(): void;

    protected abstract choose(edits: readonly IProvidedEdit[]): Promise<void>;

    public async run(): Promise<void> {
        const answers = new DisposableStore();
        try {
            const edits = await this.provide(answers);
            if (!this.isOver()) await this.choose(edits);
        } finally {
            answers.dispose();
        }
    }

    /** Upstream `getPasteEdits`. */
    private async provide(answers: DisposableStore): Promise<readonly IProvidedEdit[]> {
        const target = createRequest(this.editor, this.ranges);
        if (this.plan.copied.length > 0) await this.mergeInDataFromCopy();
        if (this.isOver()) return [];
        const { dataTransfer } = this;
        const mimeTypes = dataTransfer.map(([mimeType]) => mimeType);
        const providers = this.plan.providers.filter(({ pasteMimeTypes }) => matchesAny(pasteMimeTypes, mimeTypes));
        const request = { ...target, dataTransfer, ...this.plan.context };
        const lists = await Promise.all(providers.map((provider) => this.ask(provider, request, answers)));
        return sortEditsByYieldTo(lists.flat());
    }

    /** Upstream `mergeInDataFromCopy`: an item of a provider with a higher priority wins. */
    private async mergeInDataFromCopy(): Promise<void> {
        const copied = await Promise.all(this.plan.copied);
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

    /** `false` — nothing went in, though the paste is not over. */
    protected async apply({ edit, provider }: IProvidedEdit): Promise<boolean> {
        // Upstream makes a snippet of the text too, which would indent its lines anew.
        if (provider === PLAIN_TEXT_PROVIDER) {
            this.pasteAtSelections();
            return true;
        }
        const resolved = await this.resolve(edit, provider);
        if (this.isOver()) return true;
        if (resolved === null) return false;
        const combined = createCombinedWorkspaceEdit(this.editor.uri.toString(), this.ranges, resolved);
        this.finish();
        // An edit of nothing is an answer too: the provider took the paste over.
        return combined.length === 0 || this.options.applyEdit(combined, resolved.title);
    }

    private async resolve(
        edit: DocumentPasteEdit,
        provider: DocumentPasteEditProvider,
    ): Promise<DocumentPasteEdit | null> {
        if (provider.resolveDocumentPasteEdit === undefined) return edit;
        return this.orNull(provider.resolveDocumentPasteEdit(edit, this.cancellation.token));
    }

    private orNull<T>(answer: Promise<T | null>): Promise<T | null> {
        return orNull(answer, () => this.isOver());
    }

    /** Upstream `applyDefaultPasteHandler`: a provider may have replaced the text on copy. */
    protected get text(): string {
        return this.dataTransfer[0][1];
    }

    protected isOver(): boolean {
        return this.store.isDisposed;
    }

    protected isStateChanged(): boolean {
        const { document, selections } = this.editor.viewState;
        return document.versionId !== this.versionId || !selectionsEqual(selections, this.selections);
    }

    /** The paste as it would have been without providers. */
    protected pasteAtSelections(): void {
        this.finish();
        this.editor.pushUndo(this.editor.viewState.pasteText(this.text, this.plan.paste.pasteOnNewLine));
    }

    protected finish(): void {
        this.store.dispose();
        this.cancellation.cancel();
    }
}

/** Upstream `doPasteInline`; ends with an edit of the providers or with the plain text. */
class AutomaticPasteOperation extends PasteOperation {
    /** Where the paste goes if the text changes meanwhile. */
    private readonly targets: readonly { readonly id: string; readonly replacedText: string }[];

    public constructor(editor: ICopyPasteEditor, options: ICopyPasteOptions, plan: IPastePlan) {
        super(editor, options, plan);
        const { document } = editor.viewState;
        const ids = document.deltaDecorations(
            // Stryker disable next-line ArrayDeclaration: deltaDecorations ignores an id it does not hold
            [],
            this.ranges.map((range) => ({ range, options: PASTE_TARGET })),
        );
        this.targets = ids.map((id, i) => ({ id, replacedText: document.getTextInRange(this.ranges[i]) }));
    }

    protected async choose(edits: readonly IProvidedEdit[]): Promise<void> {
        // Never empty: the plain text is always there.
        if (!(await this.apply(this.getInitialActiveEdit(edits)))) this.pasteAtSelections();
    }

    /** Upstream `getInitialActiveEditIndex`. */
    private getInitialActiveEdit(edits: readonly IProvidedEdit[]): IProvidedEdit {
        for (const wanted of this.options.preferences()) {
            const preferred = edits.find(({ kind }) => kindContains(wanted, kind));
            if (preferred !== undefined) return preferred;
        }
        return edits[0];
    }

    public giveUp(): void {
        if (this.isOver()) return;
        if (this.isStateChanged()) this.pasteAtTargets();
        else this.pasteAtSelections();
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
        const { pasteOnNewLine } = this.plan.paste;
        this.editor.applyExternalEdits(computePasteEdits(ranges, this.text, pasteOnNewLine), "paste");
    }

    protected override finish(): void {
        super.finish();
        this.editor.viewState.document.deltaDecorations(
            this.targets.map(({ id }) => id),
            [],
        );
    }
}

/**
 * Upstream `showPasteAsPick`; ends with the chosen edit or, as there, with nothing: the user asked for that very edit.
 * Deviation: the edit is resolved, as the API promises; upstream forgets to.
 */
class PasteAsOperation extends PasteOperation {
    public constructor(
        editor: ICopyPasteEditor,
        options: ICopyPasteOptions,
        plan: IPastePlan,
        private readonly pick: PickPasteEdit,
    ) {
        super(editor, options, plan);
    }

    protected async choose(edits: readonly IProvidedEdit[]): Promise<void> {
        const picked = await this.pick(edits.map(({ edit }) => edit));
        const chosen = edits.find(({ edit }) => edit === picked);
        if (chosen !== undefined && !this.isOver()) await this.apply(chosen);
        this.finish();
    }

    public giveUp(): void {
        this.finish();
    }
}

interface IProvidedEdit extends Pick<DocumentPasteEdit, "kind" | "yieldTo"> {
    readonly edit: DocumentPasteEdit;
    readonly provider: DocumentPasteEditProvider;
}
