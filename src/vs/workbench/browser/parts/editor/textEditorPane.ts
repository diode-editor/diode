import * as path from "node:path";

import type { CursorStyle } from "@tuidom/core/common/cursorStyle";
import type { OverlayAnchorPosition } from "@tuidom/core/dom/overlayLayer";
import type { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";

import { Emitter, Event } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable } from "../../../../base/common/lifecycle.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import type { CodeLensHoverEvent } from "../../../../editor/browser/editorElement.ts";
import type {
    EditorMouseLeaveEvent,
    IEditorMouseEvent,
    IEditorTextMouseTarget,
} from "../../../../editor/browser/editorMouseTarget.ts";
import type { EditorCursorStyleSetting } from "../../../../editor/common/config/editorCursorStyle.ts";
import type { EndOfLine } from "../../../../editor/common/core/endOfLine.ts";
import type { IPosition } from "../../../../editor/common/core/iPosition.ts";
import type { IRange } from "../../../../editor/common/core/iRange.ts";
import type { ITextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { IDidCopyEvent } from "../../../../editor/common/iDidCopyEvent.ts";
import type { IWillPasteEvent } from "../../../../editor/common/iWillPasteEvent.ts";
import type { ILink } from "../../../../editor/common/languages/iLinkSource.ts";
import { DEFAULT_ENCODING } from "../../../../editor/common/model/encoding.ts";
import type { IDocumentLanguageChange } from "../../../../editor/common/model/iDocumentLanguageChange.ts";
import type { IExternalDecorations } from "../../../../editor/common/model/iEditorDecoration.ts";
import type { IExtensionTextDecorationSet } from "../../../../editor/common/model/iExtensionTextDecoration.ts";
import type { IGhostText } from "../../../../editor/common/model/iGhostText.ts";
import type {
    IGlyphMarginClick,
    IGlyphMarginDecoration,
    IGutterContextMenu,
    ILineHighlightDecoration,
} from "../../../../editor/common/model/iGlyphMarginDecoration.ts";
import type { IGutterChangeDecoration } from "../../../../editor/common/model/iGutterChangeDecoration.ts";
import type { IInlineInsertion } from "../../../../editor/common/model/iInlineInsertion.ts";
import type {
    ILineMessageClick,
    ILineMessageDecoration,
} from "../../../../editor/common/model/iLineMessageDecoration.ts";
import type { IOverviewRulerDecoration } from "../../../../editor/common/model/iOverviewRulerDecoration.ts";
import type { IUndoElement } from "../../../../editor/common/model/iUndoElement.ts";
import type { EditorViewState, WordWrapMode } from "../../../../editor/common/viewModel/editorViewState.ts";
import type { ICursorStateComputer } from "../../../../editor/common/viewModel/trackedSelections.ts";
import type {
    ICodeLensOptions,
    ICodeLensPick,
} from "../../../../editor/contrib/codelens/browser/codeLensController.ts";
import type { IColorDecoratorsOptions } from "../../../../editor/contrib/colorPicker/browser/colorDetector.ts";
import type {
    IInlayHintsOptions,
    RenderedInlayHintLabelPart,
} from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";
import type { IMarkerDecoration } from "../../../../platform/markers/common/iMarker.ts";
import type { WorkbenchColorKey } from "../../../../platform/theme/common/colors/colorContributions.ts";
import type { IUndoRedoElement } from "../../../../platform/undoRedo/common/iUndoRedoElement.ts";
import type { BaseTextEditorModel, IUndoStops } from "../../../common/editor/textEditorModel.ts";
import { type SaveOutcome, TextFileModel } from "../../../services/textfile/common/textFileModel.ts";

import type { EditorComponent, IIndentConfiguration, ScrollbarMarkersSetting } from "./editorComponent.ts";
import type { IDecorationHover } from "./extensionTextDecorations.ts";
import { DEFAULT_EDITOR_ID, type IEditorPane } from "./iEditorPane.ts";

/**
 * The "model + view component" pair of one text editor; owns both.
 * Anything not in {@link IEditorPane} (saving, EOL, encoding, folding) is available
 * only to callers that explicitly ask for a text pane.
 */
export class TextEditorPane<TModel extends BaseTextEditorModel = BaseTextEditorModel>
    extends Disposable
    implements IEditorPane
{
    private readonly onDidChangeReadOnlyEmitter = this.register(new Emitter<void>());
    private readonly onDidCopyEmitter = this.register(new Emitter<IDidCopyEvent>());
    /**
     * An editor outside the tab strip (Output in the bottom panel): it becomes `getActivePane()`
     * through focus, but consumers that work with tabs must skip it.
     */
    public detached = false;

    public readonly editorId = DEFAULT_EDITOR_ID;

    /**
     * @param modelOwnership — a model registry reference to dispose instead of the model itself: the model
     * dies with the last reference, so tabs of one file in different groups survive closing any one
     * of them. Without it the pane owns the model.
     */
    public constructor(
        public readonly model: TModel,
        public readonly component: EditorComponent,
        modelOwnership?: IDisposable,
    ) {
        super();
        this.register(component);
        this.register(modelOwnership ?? model);
        // The large-file mode (docs/arch/Editor.md): a deviation from upstream, where the file stays editable.
        // Every tab of the model opens read-only; "Enable Editing" releases them all through the model event,
        // whose only transition is true → false.
        if (model.isTooLargeForTokenization || model.isReadonlyFileSystem || model.isReadonlyByStat) {
            component.viewState.readOnly = true;
        }
        this.register(
            model.onDidChangeTooLargeForTokenization(() => {
                this.readOnly = false;
            }),
        );
        this.register(
            model.onDidChangeReadonlyByStat(() => {
                this.readOnly = model.isReadonlyByStat;
            }),
        );
    }

    /** The model's large-file mode; consumers that skip work on it (quick diff) read it from the pane. */
    public get isTooLargeForTokenization(): boolean {
        return this.model.isTooLargeForTokenization;
    }

    public onDidChangeTooLargeForTokenization(listener: () => void): IDisposable {
        return this.model.onDidChangeTooLargeForTokenization(listener);
    }

    public onDidChangeState(cb: () => void): IDisposable {
        const subscriptions = [
            this.onDidChangeContent(cb),
            this.onDidChangeEol(cb),
            this.onDidChangeDiskState(cb),
            this.onDidChangeReadOnly(cb),
            // The model event, not the onDidSave slot: a document can have several
            // tabs, and every one of them must repaint.
            this.onDidSave(cb),
        ];
        return {
            dispose: () => {
                for (const subscription of subscriptions) subscription.dispose();
            },
        };
    }

    /** `null` for synthetic buffers (Output, a virtual document, a snapshot). */
    public get fileModel(): TextFileModel | null {
        return this.model instanceof TextFileModel ? this.model : null;
    }

    public get uri(): Uri {
        return this.model.uri;
    }

    /** For when the resource can't express the label: `a.ts (dev)` can't be derived from a `git:` uri with a JSON query. */
    public labelOverride: string | null = null;

    public get label(): string {
        if (this.labelOverride !== null) return this.labelOverride;
        const uri = this.model.uri;
        // Any scheme (a file, an untitled buffer with a whole path, an extension's provider resource) is named by the
        // basename of its path, as upstream `labelService.getUriBasenameLabel`.
        return path.posix.basename(uri.path);
    }

    public get fileName(): string | null {
        return this.fileModel?.fileName ?? null;
    }

    public get absoluteFilePath(): string | null {
        return this.fileModel?.absoluteFilePath ?? null;
    }

    public get isDirtyForExtensions(): boolean {
        return this.model.isDirtyForExtensions;
    }

    public get isModified(): boolean {
        return this.model.isModified;
    }

    public get isOrphaned(): boolean {
        return this.fileModel?.isOrphaned ?? false;
    }

    public get eol(): EndOfLine {
        return this.model.eol;
    }

    public get encoding(): string {
        return this.fileModel?.encoding ?? DEFAULT_ENCODING;
    }

    public get languageId(): string {
        return this.model.languageId;
    }

    public get hasDiskConflict(): boolean {
        return this.fileModel?.hasDiskConflict ?? false;
    }

    public get undoContext(): string {
        return this.model.undoContext;
    }

    public get onDidSave(): Event<void> {
        return this.fileModel?.onDidSaveDocument ?? Event.None;
    }

    public set backgroundToken(token: WorkbenchColorKey) {
        this.component.backgroundToken = token;
    }

    public onDidChangeSelection(cb: () => void): IDisposable {
        return this.component.onDidChangeSelection(cb);
    }

    private requireFileModel(operation: string): TextFileModel {
        const fileModel = this.fileModel;
        if (fileModel === null) throw new Error(`${operation}: buffer ${this.uri.toString()} has no file`);
        return fileModel;
    }

    public openFile(uri: Uri): void {
        this.requireFileModel("openFile").openFile(uri);
    }

    public save(options?: { overwrite?: boolean }): Promise<SaveOutcome> {
        return this.fileModel?.save(options) ?? Promise.resolve("no-file");
    }

    public saveWithEncoding(encoding: string, options?: { overwrite?: boolean }): Promise<SaveOutcome> {
        return this.fileModel?.saveWithEncoding(encoding, options) ?? Promise.resolve("no-file");
    }

    /** For a synthetic buffer, the caller writes the copy to disk (`fileActions`, like upstream). */
    public saveAs(newPath: string): Promise<void> {
        return this.requireFileModel("saveAs").saveAs(newPath);
    }

    public revertToDisk(): boolean {
        return this.fileModel?.revertToDisk() ?? false;
    }

    public reopenWithEncoding(encoding: string): Promise<boolean> {
        return this.fileModel?.reopenWithEncoding(encoding) ?? Promise.resolve(false);
    }

    public setEncoding(encoding: string): void {
        if (this.readOnly) return;
        this.fileModel?.setEncoding(encoding);
    }

    public setEol(eol: EndOfLine): void {
        if (this.readOnly) return;
        this.model.setEol(eol, this.component.editTarget);
    }

    public setLanguage(languageId: string): void {
        this.model.setLanguage(languageId);
    }

    public getText(): string {
        return this.model.getText();
    }

    /** Cheaper than `getText().split("\n")`. */
    public getLinesContent(): string[] {
        return this.model.document.getLinesContent();
    }

    /**
     * `computeCursorState` sets the selections after the batch (inverse edits come in `edits`
     * order); without it selections shift with the edits, like `editor.executeEdits`.
     */
    public applyExternalEdits(
        edits: readonly ITextEdit[],
        label: string,
        computeCursorState?: ICursorStateComputer,
        undoStops?: IUndoStops,
    ): void {
        this.model.applyExternalEdits(edits, label, this.component.editTarget, computeCursorState, undoStops);
    }

    /**
     * Returns the undo step to the caller instead of pushing it to the document's bucket, so a bulk
     * edit can build ONE step for the whole `workspace.applyEdit`.
     */
    public applyEditsIntoLastUndoStep(edits: readonly ITextEdit[], label: string): void {
        this.model.applyEditsIntoLastUndoStep(edits, label, this.component.editTarget);
    }

    public applyExternalEditsDetached(edits: readonly ITextEdit[], label: string): IUndoRedoElement | null {
        return this.model.applyExternalEditsDetached(edits, label, this.component.editTarget);
    }

    /** A snippet insert inside `run` included: the bulk edit makes one step for the whole `workspace.applyEdit`. */
    public captureDetachedStep(run: () => void): IUndoRedoElement | null {
        return this.model.captureDetachedStep(run);
    }

    public setEolDetached(eol: EndOfLine): IUndoRedoElement | null {
        return this.model.setEolDetached(eol, this.component.editTarget);
    }

    public undo(): void {
        if (this.readOnly) return;
        // This view is the acting one: the step's selection snapshot is restored into it.
        this.model.undo(this.component.viewState);
    }

    public redo(): void {
        if (this.readOnly) return;
        this.model.redo(this.component.viewState);
    }

    public onDidChangeContent(listener: () => void): IDisposable {
        return this.model.onDidChangeContent(listener);
    }

    public onDidChangeLanguage(listener: (change: IDocumentLanguageChange) => void): IDisposable {
        return this.model.onDidChangeLanguage(listener);
    }

    public onDidChangeEol(listener: () => void): IDisposable {
        return this.model.onDidChangeEol(listener);
    }

    public onDidChangeEncoding(listener: () => void): IDisposable {
        return (this.fileModel?.onDidChangeEncoding ?? Event.None)(listener);
    }

    public onDidChangeDiskState(listener: () => void): IDisposable {
        return (this.fileModel?.onDidChangeDiskState ?? Event.None)(listener);
    }

    public get view(): ScrollBarDecorator {
        return this.component.view;
    }

    public get viewState(): EditorViewState {
        return this.component.viewState;
    }

    public scrollHorizontally(columns: number): void {
        this.component.scrollHorizontally(columns);
    }

    public get versionId(): number {
        return this.model.document.versionId;
    }

    public setDecorations(decorations: IExternalDecorations): void {
        this.component.setDecorations(decorations);
    }

    public getSelectedTexts(): string[] {
        return this.component.viewState.getSelectedTexts();
    }

    /**
     * `EditorViewState` itself blocks edits; the flag covers the paths that bypass it: undo/redo,
     * EOL and encoding go to `TextFileModel` directly.
     */
    public get readOnly(): boolean {
        return this.component.viewState.readOnly;
    }

    /** A read-only file system wins over everything, the session toggle included (upstream `isReadonly`). */
    public set readOnly(value: boolean) {
        if (this.component.viewState.readOnly === value || (!value && this.model.isReadonlyFileSystem)) return;
        this.component.viewState.readOnly = value;
        this.onDidChangeReadOnlyEmitter.fire();
    }

    public readonly onDidChangeReadOnly = this.onDidChangeReadOnlyEmitter.event;

    public onDidChangeCursorPosition(listener: () => void): IDisposable {
        return this.component.onDidChangeCursorPosition(listener);
    }

    public onWillType(listener: (text: string) => void): IDisposable {
        return this.component.onWillType(listener);
    }

    public onDidType(listener: (text: string) => void): IDisposable {
        return this.component.onDidType(listener);
    }

    public onDidTypeNewLine(listener: () => void): IDisposable {
        return this.component.onDidTypeNewLine(listener);
    }

    public readonly onDidCopy = this.onDidCopyEmitter.event;

    /** The copy commands work on the clipboard themselves; the editor passes the word to its contributions. */
    public notifyCopy(event: IDidCopyEvent): void {
        this.onDidCopyEmitter.fire(event);
    }

    public onWillPaste(listener: (event: IWillPasteEvent) => void): IDisposable {
        return this.component.onWillPaste(listener);
    }

    public getCaretAnchor(): OverlayAnchorPosition | null {
        return this.component.getCaretAnchor();
    }

    public onMouseMove(listener: (event: IEditorMouseEvent) => void): IDisposable {
        return this.component.onMouseMove(listener);
    }

    public onMouseLeave(listener: (event: EditorMouseLeaveEvent) => void): IDisposable {
        return this.component.onMouseLeave(listener);
    }

    public onMouseDown(listener: () => void): IDisposable {
        return this.component.onMouseDown(listener);
    }

    public getMouseTargetAnchor(target: IEditorTextMouseTarget): OverlayAnchorPosition | null {
        return this.component.getMouseTargetAnchor(target);
    }

    public containsScreenCell(screenX: number, screenY: number): boolean {
        return this.component.containsScreenCell(screenX, screenY);
    }

    public showContextMenu(): void {
        this.component.showContextMenu();
    }

    public focusEditor(): void {
        this.component.focus();
    }

    /** As if typed on the keyboard: auto-close, indent, `onEnterRules`, suggest triggers. */
    public insertLineBreak(): void {
        this.component.insertLineBreak();
    }

    public typeText(text: string): void {
        this.component.typeText(text);
    }

    public paste(text: string, pasteOnNewLine: boolean): void {
        this.component.paste(text, pasteOnNewLine);
    }

    public pasteText(text: string, pasteOnNewLine: boolean): void {
        this.component.pasteText(text, pasteOnNewLine);
    }

    public pushUndo(element: IUndoElement | undefined, typing = false): void {
        this.component.pushUndo(element, typing);
    }

    public setIndentOptions(patch: { tabSize?: number; insertSpaces?: boolean }): void {
        this.component.setIndentOptions(patch);
    }

    public onDidChangeIndentOptions(listener: () => void): IDisposable {
        return this.component.onDidChangeIndentOptions(listener);
    }

    public applyIndentConfiguration(config: IIndentConfiguration): void {
        this.component.applyIndentConfiguration(config);
    }

    public setOccurrenceHighlightEnabled(enabled: boolean): void {
        this.component.setOccurrenceHighlightEnabled(enabled);
    }

    /** `editor.occurrencesHighlightDelay`. */
    public setOccurrenceHighlightDelay(delay: number): void {
        this.component.setOccurrenceHighlightDelay(delay);
    }

    /** `editor.action.wordHighlight.trigger`. */
    public triggerWordHighlight(): void {
        this.component.triggerWordHighlight();
    }

    /** `diode.icons.nerdFont`: the glyph set of the folding chevrons. */
    public setNerdFont(nerdFont: boolean): void {
        this.component.setNerdFont(nerdFont);
    }

    /**
     * `TextEditor.options.cursorStyle` from an extension: beats `editor.cursorStyle` while the pane lives
     * and is never written to settings (upstream `updateOptions` on the code editor).
     */
    public cursorStyleOverride: EditorCursorStyleSetting | undefined = undefined;

    private cursorStyleSettingValue: EditorCursorStyleSetting | undefined = undefined;
    private readonly onDidChangeCursorStyleSettingEmitter = this.register(new Emitter<void>());

    /** The override or `editor.cursorStyle`, before the terminal folds it into its three shapes. */
    public get cursorStyleSetting(): EditorCursorStyleSetting | undefined {
        return this.cursorStyleSettingValue;
    }

    /** Fires only when {@link cursorStyleSetting} actually changes. */
    public readonly onDidChangeCursorStyleSetting = this.onDidChangeCursorStyleSettingEmitter.event;

    /** `style` is what the terminal draws for `setting`. */
    public setCursorStyle(setting: EditorCursorStyleSetting | undefined, style: CursorStyle | null): void {
        this.component.setCursorStyle(style);
        if (this.cursorStyleSettingValue === setting) return;
        this.cursorStyleSettingValue = setting;
        this.onDidChangeCursorStyleSettingEmitter.fire();
    }

    public setAutoIndent(setting: string): void {
        this.component.setAutoIndent(setting);
    }

    public setAutoIndentOnPaste(enabled: boolean, withinString: boolean): void {
        this.component.setAutoIndentOnPaste(enabled, withinString);
    }

    public setWordSeparators(separators?: string): void {
        this.component.setWordSeparators(separators);
    }

    public setCursorSurroundingLines(lines: number): void {
        this.component.setCursorSurroundingLines(lines);
    }

    public setScrollbarMarkers(placement: ScrollbarMarkersSetting): void {
        this.component.setScrollbarMarkers(placement);
    }

    public setFoldingMaximumRegions(limit: number): void {
        this.component.setFoldingMaximumRegions(limit);
    }

    public setColorDecorators(options: IColorDecoratorsOptions): void {
        this.component.setColorDecorators(options);
    }

    public setLinksEnabled(enabled: boolean): void {
        this.component.setLinksEnabled(enabled);
    }

    public onDidClickLink(listener: (link: ILink) => void): IDisposable {
        return this.component.onDidClickLink(listener);
    }

    public getLinksAtSelections(): readonly ILink[] {
        return this.component.getLinksAtSelections();
    }

    public onDidClickInlayHintPart(listener: (part: RenderedInlayHintLabelPart) => void): IDisposable {
        return this.component.onDidClickInlayHintPart(listener);
    }

    public setInlayHints(options: IInlayHintsOptions): void {
        this.component.setInlayHints(options);
    }

    public setCodeLens(options: ICodeLensOptions): void {
        this.component.setCodeLens(options);
    }

    public onDidHoverCodeLens(listener: (event: CodeLensHoverEvent) => void): IDisposable {
        return this.component.onDidHoverCodeLens(listener);
    }

    public getCodeLensPicksAtLine(line: number): Promise<readonly ICodeLensPick[]> {
        return this.component.getCodeLensPicksAtLine(line);
    }

    /**
     * Diff sides are aligned by view lines, and wrapping would break that. The override lives in
     * the setter rather than in the callers, so it covers both config live reload and Alt+Z.
     */
    public wordWrapForcedOff = false;

    public setWordWrap(mode: WordWrapMode, column: number): void {
        this.component.setWordWrap(this.wordWrapForcedOff ? "off" : mode, column);
    }

    public setSearchDecorations(matches: IRange[], currentIndex: number): void {
        this.component.setSearchDecorations(matches, currentIndex);
    }

    public setMarkerDecorations(decorations: readonly IMarkerDecoration[]): void {
        this.component.setMarkerDecorations(decorations);
    }

    public setGutterChangeDecorations(decorations: readonly IGutterChangeDecoration[]): void {
        this.component.setGutterChangeDecorations(decorations);
    }

    public setOverviewRulerDecorations(decorations: readonly IOverviewRulerDecoration[]): void {
        this.component.setOverviewRulerDecorations(decorations);
    }

    public setGlyphMarginDecorations(owner: string, decorations: readonly IGlyphMarginDecoration[]): void {
        this.component.setGlyphMarginDecorations(owner, decorations);
    }

    public setGlyphMarginReserved(reserved: boolean): void {
        this.component.setGlyphMarginReserved(reserved);
    }

    public setLineHighlightDecorations(decorations: readonly ILineHighlightDecoration[]): void {
        this.component.setLineHighlightDecorations(decorations);
    }

    public onDidClickGlyphMargin(listener: (click: IGlyphMarginClick) => void): IDisposable {
        return this.component.onDidClickGlyphMargin(listener);
    }

    /** The owner's glyphs by the line they are on now. */
    public getGlyphMarginDecorations(owner: string): ReadonlyMap<number, IGlyphMarginDecoration> {
        return this.component.getGlyphMarginDecorations(owner);
    }

    /** A right click on the line numbers or the glyph lane: the line's context menu. */
    public onDidContextMenuGutter(listener: (event: IGutterContextMenu) => void): IDisposable {
        return this.component.onDidContextMenuGutter(listener);
    }

    public setLineMessageDecorations(owner: string, decorations: readonly ILineMessageDecoration[]): void {
        this.component.setLineMessageDecorations(owner, decorations);
    }

    /** The owner's cells absent from the document, drawn before their offsets (the inline breakpoints). */
    public setOwnedInlineInsertions(owner: string, insertions: readonly IInlineInsertion[]): void {
        this.component.setOwnedInlineInsertions(owner, insertions);
    }

    public getLineMessageDecorations(owner: string): ReadonlyMap<number, ILineMessageDecoration> {
        return this.component.getLineMessageDecorations(owner);
    }

    public onDidClickLineMessage(listener: (click: ILineMessageClick) => void): IDisposable {
        return this.component.onDidClickLineMessage(listener);
    }

    public getVisibleLineRange(): { startLine: number; endLine: number } {
        return this.component.getVisibleLineRange();
    }

    public onDidChangeVisibleRange(listener: () => void): IDisposable {
        return this.component.onDidChangeVisibleRange(listener);
    }

    public setExtensionTextDecorations(set: IExtensionTextDecorationSet): void {
        this.component.setExtensionTextDecorations(set);
    }

    public getDecorationHovers(position: IPosition): IDecorationHover[] {
        return this.component.getDecorationHovers(position);
    }

    public setGhostText(ghost: IGhostText | null): void {
        this.component.setGhostText(ghost);
    }

    public revealRange(range: IRange): void {
        this.component.revealRange(range);
    }

    public get lineCount(): number {
        return this.component.lineCount;
    }

    public get primaryCursorLine(): number {
        return this.component.primaryCursorLine;
    }

    public get primaryCursorColumn(): number {
        return this.component.primaryCursorColumn;
    }

    public goToPosition(line: number, column = 0): void {
        this.component.goToPosition(line, column);
    }

    public foldAtCursor(): void {
        this.component.foldAtCursor();
    }

    public unfoldAtCursor(): void {
        this.component.unfoldAtCursor();
    }

    public toggleFoldAtCursor(): void {
        this.component.toggleFoldAtCursor();
    }

    public foldAll(): void {
        this.component.foldAll();
    }

    public unfoldAll(): void {
        this.component.unfoldAll();
    }

    public foldRecursivelyAtCursor(): void {
        this.component.foldRecursivelyAtCursor();
    }

    public unfoldRecursivelyAtCursor(): void {
        this.component.unfoldRecursivelyAtCursor();
    }

    public foldLevel(level: number): void {
        this.component.foldLevel(level);
    }

    public gotoNextFold(): void {
        this.component.gotoNextFold();
    }

    public gotoPreviousFold(): void {
        this.component.gotoPreviousFold();
    }
}

/** A bare `instanceof` on the generic class narrows to `TextEditorPane<any>`. */
export function isTextEditorPane(pane: unknown): pane is TextEditorPane {
    return pane instanceof TextEditorPane;
}
