import { equals } from "../../../base/common/arrays.ts";
import { Emitter } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";
import { combinedDisposable, Disposable, DisposableStore } from "../../../base/common/lifecycle.ts";
import { Uri, UriUtils } from "../../../base/common/uri.ts";
import { cursorStyleToApi } from "../../../editor/common/config/editorCursorStyle.ts";
import { clampPositionToDocument } from "../../../editor/common/core/iPosition.ts";
import { type IRange, rangesEqual } from "../../../editor/common/core/iRange.ts";
import { createSelection } from "../../../editor/common/core/iSelection.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../../../editor/common/languages/iLanguageService.ts";
import type { EditorViewState } from "../../../editor/common/viewModel/editorViewState.ts";
import { DiffEditorPane2 } from "../../browser/parts/editor/diffEditorPane2.ts";
import type { IEditorPane } from "../../browser/parts/editor/iEditorPane.ts";
import { isTextEditorPane, TextEditorPane } from "../../browser/parts/editor/textEditorPane.ts";
import type { BaseTextEditorModel } from "../../common/editor/textEditorModel.ts";
import type { EditorGroup } from "../../services/editor/browser/editorGroupModel.ts";
import { ACTIVE_GROUP, columnToEditorGroup } from "../../services/editor/common/editorGroupColumn.ts";
import type { IEditorGroupsService } from "../../services/editor/common/editorGroupsService.ts";
import type { IEditorService } from "../../services/editor/common/editorService.ts";
import type { IEditorLayoutService } from "../common/iEditorLayoutService.ts";
import type {
    IWireChangeLanguageParams,
    IWireChangeLanguageResult,
    IWireCloseGroupsParams,
    IWireCloseTabsParams,
    IWireCreateUntitledParams,
    IWireEditorLayout,
    IWireEditorOptions,
    IWireEditorPropertiesChanged,
    IWireOpenTextDocumentParams,
    IWireSelection,
    IWireShowTextDocumentParams,
    IWireShowTextDocumentResult,
    IWireTabGroupSnapshot,
    IWireTabSnapshot,
    IWireUriParams,
} from "../common/wireTypes.ts";

/** A `showTextDocument` ViewColumn beyond the group count catches up by creating trailing groups (AS-5). */
export class EditorLayoutServiceAdapter extends Disposable implements IEditorLayoutService {
    private readonly onDidChangeLayoutEmitter = this.register(new Emitter<IWireEditorLayout>());
    private flushScheduled = false;
    private pendingLayout = false;
    /** The document had no model when the extension set its language: the choice waits for the tab. */
    private readonly pendingLanguages = new Map<string, string>();
    /**
     * The newest call that takes focus: a slower, older open must not end up on top of it. Kept only while
     * calls are in flight: after that, focus belongs to the user.
     */
    private latestFocusedShow: { readonly group: EditorGroup; readonly uri: Uri } | null = null;
    private showsInFlight = 0;
    private readonly indentWatchers = this.register(new DisposableStore());
    private readonly onDidChangeEditorPropertiesEmitter = this.register(new Emitter<IWireEditorPropertiesChanged>());
    private readonly visibleEditorWatchers = this.register(new DisposableStore());
    /** What each editor last reported: a hidden one keeps it, as upstream, so showing it again reports only a change. */
    private readonly reported = new WeakMap<
        TextEditorPane,
        { readonly options: IWireEditorOptions; readonly visibleRanges: readonly IRange[] }
    >();
    private activeBeforeShows: EditorGroup;

    public constructor(
        private readonly editors: IEditorService,
        private readonly groups: IEditorGroupsService,
        private readonly languages: Pick<
            ILanguageService,
            "getRegisteredLanguageIds" | "getLanguageIdForResource" | "requestLanguageFeatures"
        > = NULL_LANGUAGE_SERVICE,
    ) {
        super();
        this.activeBeforeShows = groups.activeGroup;
        this.register(
            groups.onDidGroupsChange(() => {
                this.scheduleLayoutPush();
            }),
        );
        this.register(
            groups.onDidActiveGroupChange(() => {
                this.scheduleLayoutPush();
            }),
        );
        this.register(
            editors.onDidChangeEditors(() => {
                this.applyPendingLanguages();
                this.watchIndentOptions();
                this.watchVisibleEditors();
                this.scheduleLayoutPush();
            }),
        );
        this.watchIndentOptions();
        this.watchVisibleEditors();
    }

    public readonly onDidChangeEditorProperties = this.onDidChangeEditorPropertiesEmitter.event;

    /**
     * Upstream `MainThreadTextEditor` recomputes on a scroll and a layout change; here also on an edit, which moves
     * the last line's end without a scroll (an edit from another editor of the document fires no view change), and on
     * a change of its options. Every change of the editors re-subscribes and checks them all: what did not change
     * reports nothing.
     */
    private watchVisibleEditors(): void {
        // Stryker disable next-line all: without it a pane holds a second listener, and the check coalesces them
        this.visibleEditorWatchers.clear();
        for (const { pane } of this.visibleEditors()) {
            const schedule = (): void => {
                this.scheduleProperties();
            };
            this.visibleEditorWatchers.add(
                combinedDisposable(
                    pane.onDidChangeVisibleRange(schedule),
                    pane.onDidChangeContent(schedule),
                    pane.onDidChangeIndentOptions(schedule),
                    pane.onDidChangeCursorStyleSetting(schedule),
                ),
            );
        }
        this.scheduleProperties();
    }

    /** Not coalesced: a second check in the same tick finds every editor where it was last reported. */
    private scheduleProperties(): void {
        queueMicrotask(() => {
            this.flushProperties();
        });
    }

    /** An editor hidden while it waited reports nothing: the extension host has already dropped it. */
    private flushProperties(): void {
        for (const { pane, group } of this.visibleEditors()) {
            const before = this.reported.get(pane);
            const options = editorOptionsOf(pane);
            const visibleRanges = this.visibleRangesOf(group, pane);
            // A newly visible editor starts from its tab's indentation in the snapshot and the configured style, as
            // upstream's new editor arrives with its options: no change event.
            const optionsChanged = before !== undefined && !sameEditorOptions(before.options, options);
            const rangesChanged = !equals(before?.visibleRanges, visibleRanges, rangesEqual);
            if (!optionsChanged && !rangesChanged) continue;
            this.reported.set(pane, { options, visibleRanges });
            this.onDidChangeEditorPropertiesEmitter.fire({
                uri: pane.uri.toString(),
                groupId: group.id,
                ...(optionsChanged ? { options } : {}),
                ...(rangesChanged ? { visibleRanges } : {}),
            });
        }
    }

    /**
     * An editor shown for the first time is not laid out until the next frame, so its viewport is the view state's
     * default. It borrows the size of an editor already on screen: itself once laid out, else the latest of its group
     * (the tab it replaces), else the latest of another group (a split). Extensions read `visibleRanges` on
     * the activation event, before that frame (#1226); the frame's layout corrects any difference.
     */
    private visibleRangesOf(group: EditorGroup, pane: IEditorPane & { readonly viewState: EditorViewState }): IRange[] {
        const donor = [
            pane,
            ...group.getMruOrder(),
            ...this.groups.groups.flatMap((candidate) => candidate.getMruOrder()),
        ].find((candidate) => candidate.view.lastLayoutConstraints !== null)?.viewState;
        if (donor !== undefined) {
            pane.viewState.viewportHeight = donor.viewportHeight;
            pane.viewState.viewportWidth = donor.viewportWidth;
        }
        return pane.viewState.getVisibleRanges();
    }

    /** Upstream's visible text editors: the active text tab of every group and the model-backed sides of a diff. */
    private visibleEditors(): { pane: TextEditorPane; group: EditorGroup }[] {
        return this.groups.groups.flatMap((group) => {
            const active = group.activePane;
            const panes =
                active instanceof DiffEditorPane2 ? diffSidePanes(active) : isTextEditorPane(active) ? [active] : [];
            return panes.map((pane) => ({ pane, group }));
        });
    }

    /** `TextEditor.options` reads the snapshot: detection and the status bar picker must reach it. */
    private watchIndentOptions(): void {
        // Stryker disable next-line all: without it a pane holds a second listener, and the push coalesces them
        this.indentWatchers.clear();
        for (const pane of this.groups.groups.flatMap((group) => group.getPanes())) {
            if (!(pane instanceof TextEditorPane)) continue;
            this.indentWatchers.add(
                pane.onDidChangeIndentOptions(() => {
                    this.scheduleLayoutPush();
                }),
            );
        }
    }

    public getLayoutSnapshot(): IWireEditorLayout {
        const groups = this.groups.groups.map((group) => this.snapshotGroup(group));
        return { groups };
    }

    public readonly onDidChangeLayout = this.onDidChangeLayoutEmitter.event;

    public flushPendingLayout(): void {
        if (!this.pendingLayout) return;
        this.pendingLayout = false;
        const layout = this.getLayoutSnapshot();
        this.onDidChangeLayoutEmitter.fire(layout);
    }

    public async showTextDocument(params: IWireShowTextDocumentParams): Promise<IWireShowTextDocumentResult> {
        const uri = canonicalUri(params.uri);
        const focus = params.preserveFocus !== true;
        // Calls in flight have already moved the active group: the one to go back to predates all of them.
        if (this.showsInFlight === 0) this.activeBeforeShows = this.groups.activeGroup;
        const previousActive = this.activeBeforeShows;
        const target = columnToEditorGroup(this.groups, params.viewColumn ?? ACTIVE_GROUP, uri);

        const show = { group: target, uri };
        if (focus) this.latestFocusedShow = show;

        // Upstream `isUntitledWithAssociatedResource`: `Untitled-N` is a name, anything else a path to save to.
        if (uri.scheme === "untitled") {
            // Stryker disable next-line Regex: the pattern is not anchored, `\d` and `\d+` match the same names
            this.editors.createUntitled({ uri, associated: uri.path.length > 1 && !/Untitled-\d+/.test(uri.path) });
        }
        // Await the open: a non-disk resource (`jdt:`) arrives from the scheme provider
        // as a promise, and the selection from `params` must be applied to it. The group is explicit:
        // the column is already resolved, and a locked one the extension named must not redirect.
        this.showsInFlight++;
        await this.editors.openUri(uri, { focus, group: target });
        this.showsInFlight--;

        // The target group and its tab, not "whatever is active now": requests of one tick all open
        // before this continuation runs, so the active group already belongs to the last of them.
        const editor = target.getPane(target.findPaneIndex(uri));
        if (isTextEditorPane(editor) && params.selection !== undefined) {
            const s = params.selection;
            // The extension's positions may not match our text (stale index, another revision):
            // a cursor past the end of line crashes the first frame in occurrence highlighting.
            const doc = editor.model.document;
            const anchor = clampPositionToDocument(doc, { line: s.anchorLine, character: s.anchorCharacter });
            const active = clampPositionToDocument(doc, { line: s.activeLine, character: s.activeCharacter });
            editor.viewState.selections = [
                createSelection(anchor.line, anchor.character, active.line, active.character),
            ];
            editor.revealRange({ start: active, end: active });
        }

        // preserveFocus: the active group and focus stay unchanged, as in VS Code.
        if (!focus) this.groups.focusGroup(previousActive.id, { focus: false });
        // A call made in the meantime moved focus on purpose.
        this.yieldToLatestShow(show);
        if (this.showsInFlight === 0) this.latestFocusedShow = null;

        // Upstream `extHostTextEditors.showTextDocument`: a failed open rejects instead of naming another editor.
        if (editor === null) throw new Error(`Could NOT open editor for "${params.uri}".`);

        // The reply must go out AFTER layoutChanged: the host flushes before the reply.
        return {
            uri: editor.uri.toString(),
            groupId: target.id,
            viewColumn: this.groups.viewColumnOf(target),
        };
    }

    /** Only a non-disk open can finish after a newer call: it activated itself, the newer call stays on top. */
    private yieldToLatestShow(finished: { readonly group: EditorGroup; readonly uri: Uri }): void {
        const latest = this.latestFocusedShow;
        // Stryker disable next-line ConditionalExpression: equivalent, the newest call activating itself again changes nothing
        if (latest === null || latest === finished) return;
        const index = latest.group.findPaneIndex(latest.uri);
        if (index < 0) return;
        this.groups.focusGroup(latest.group.id);
        latest.group.activateTab(index);
    }

    public getLanguages(): readonly string[] {
        return this.languages.getRegisteredLanguageIds();
    }

    public openDocumentWithoutModel(uri: string): string | null {
        const languageId =
            this.pendingLanguages.get(uri) ?? this.languages.getLanguageIdForResource(Uri.parse(uri).path) ?? null;
        if (languageId !== null) this.languages.requestLanguageFeatures(languageId);
        return languageId;
    }

    public changeDocumentLanguage({ uri, languageId }: IWireChangeLanguageParams): IWireChangeLanguageResult {
        if (!this.languages.getRegisteredLanguageIds().includes(languageId)) {
            throw new Error(`Unknown language id: ${languageId}`);
        }
        const model = this.findModel(uri);
        if (model === undefined) {
            this.pendingLanguages.set(uri, languageId);
            // As a model's `setLanguage`: the extension host's document already has the new language.
            this.languages.requestLanguageFeatures(languageId);
            return { applied: false };
        }
        model.setLanguage(languageId);
        return { applied: true };
    }

    /** However the tab appeared: `showTextDocument`, quick open, the explorer. */
    private applyPendingLanguages(): void {
        for (const [uri, languageId] of this.pendingLanguages) {
            const model = this.findModel(uri);
            if (model === undefined) continue;
            this.pendingLanguages.delete(uri);
            model.setLanguage(languageId);
        }
    }

    private findModel(uri: string): BaseTextEditorModel | undefined {
        const surface = this.editors.getTextSurfaces().find((editor) => editor.model.uri.toString() === uri);
        return (
            surface?.model ??
            [...this.editors.getUntitledModelsWithoutEditor(), ...this.editors.getFileModelsWithoutEditor()].find(
                (model) => model.uri.toString() === uri,
            )
        );
    }

    public async createUntitledDocument(params: IWireCreateUntitledParams): Promise<IWireUriParams> {
        if (params.uri !== undefined) {
            const opened = await this.editors.openUntitledDocument(Uri.parse(params.uri), {
                encoding: params.encoding,
            });
            return { uri: opened.toString() };
        }
        const uri = this.editors.createUntitled({
            content: params.content,
            languageId: params.language,
            encoding: params.encoding,
        });
        return { uri: uri.toString() };
    }

    /** Upstream `$tryOpenDocument`: the document opens under its canonical uri, which is answered. */
    public async openTextDocument(params: IWireOpenTextDocumentParams): Promise<IWireUriParams | null> {
        const uri = canonicalUri(params.uri);
        const opened = await this.editors.openTextDocumentWithoutEditor(uri, params.encoding);
        return opened ? { uri: uri.toString() } : null;
    }

    /** The same confirm flow as for the user (upstream `MainThreadEditorTabs.$closeTab`); an already closed tab is a success. */
    public async closeTabs(params: IWireCloseTabsParams): Promise<boolean> {
        const targets: { group: EditorGroup; pane: IEditorPane }[] = [];
        for (const target of params.tabs) {
            const group = this.groups.groups.find((candidate) => candidate.id === target.groupId);
            if (group === undefined) continue;
            const pane = group.getPane(group.findPaneIndex(Uri.parse(target.uri)));
            if (pane !== null) targets.push({ group, pane });
        }
        let allClosed = true;
        for (const [group, entries] of Map.groupBy(targets, (entry) => entry.group)) {
            const panes = entries.map((entry) => entry.pane);
            if (!(await this.editors.closeEditors(group, panes))) allClosed = false;
        }
        return allClosed;
    }

    /** A veto in one group does not prevent closing the others (upstream `$closeGroup`). */
    public async closeGroups(params: IWireCloseGroupsParams): Promise<boolean> {
        let allClosed = true;
        for (const groupId of params.groupIds) {
            const group = this.groups.groups.find((candidate) => candidate.id === groupId);
            if (group === undefined) continue;
            if (!(await this.editors.closeAllEditors(group))) allClosed = false;
        }
        return allClosed;
    }

    private scheduleLayoutPush(): void {
        this.pendingLayout = true;
        if (this.flushScheduled) return;
        this.flushScheduled = true;
        queueMicrotask(() => {
            this.flushScheduled = false;
            this.flushPendingLayout();
        });
    }

    private snapshotGroup(group: EditorGroup): IWireTabGroupSnapshot {
        return {
            groupId: group.id,
            viewColumn: this.groups.viewColumnOf(group),
            isActive: group === this.groups.activeGroup,
            tabs: group.getPanes().map((pane) => this.snapshotTab(group, pane)),
        };
    }

    private snapshotTab(group: EditorGroup, pane: IEditorPane): IWireTabSnapshot {
        const isActive = pane === group.activePane;
        const base = {
            uri: pane.uri.toString(),
            // Upstream `Tab.label` is `EditorInput.getName()`: the tab's own name, an extension's label formatter included.
            label: this.editors.displayName(pane),
            isActive,
            isDirty: pane.isModified,
        };
        if (pane instanceof DiffEditorPane2) {
            const sides = diffSidePanes(pane);
            return {
                ...base,
                kind: "diff",
                ...(pane.originalUri !== null ? { original: pane.originalUri.toString() } : {}),
                ...(pane.modifiedUri !== null ? { modified: pane.modifiedUri.toString() } : {}),
                sideEditors: sides.map((side) => side.uri.toString()),
                ...(isActive ? { sideVisibleRanges: sides.map((side) => this.visibleRangesOf(group, side)) } : {}),
            };
        }
        // Neither text nor diff (`TabInputUnknown` in vscode): it must not be passed off as text by uri.
        if (!(pane instanceof TextEditorPane)) {
            return { ...base, kind: "unknown" };
        }
        return {
            ...base,
            kind: "text",
            languageId: pane.languageId,
            tabSize: pane.viewState.tabSize,
            insertSpaces: pane.viewState.insertSpaces,
            // Selections and visible ranges only for the active tab: they seed its editor in the extension.
            ...(isActive
                ? {
                      selections: pane.viewState.selections.map(toWireSelection),
                      visibleRanges: this.visibleRangesOf(group, pane),
                  }
                : {}),
        };
    }
}

/** Upstream `MainThreadTextEditorProperties._readOptionsFromCodeEditor`. */
/** Upstream `asCanonicalUri` for a disk resource: `/ws//a.ts` and `/ws/./a.ts` are the document and tab of `/ws/a.ts`. */
function canonicalUri(raw: string): Uri {
    const uri = Uri.parse(raw);
    return uri.scheme === "file" ? UriUtils.normalizePath(uri) : uri;
}

function editorOptionsOf(pane: TextEditorPane): IWireEditorOptions {
    return {
        tabSize: pane.viewState.tabSize,
        insertSpaces: pane.viewState.insertSpaces,
        // `Line`, upstream's default when `editor.cursorStyle` is unset.
        cursorStyle: cursorStyleToApi(pane.cursorStyleSetting) ?? 1,
    };
}

function sameEditorOptions(a: IWireEditorOptions, b: IWireEditorOptions): boolean {
    return a.tabSize === b.tabSize && a.insertSpaces === b.insertSpaces && a.cursorStyle === b.cursorStyle;
}

function diffSidePanes(pane: DiffEditorPane2): TextEditorPane[] {
    const snapshots = pane.snapshotSides();
    const [original, modified] = pane.sidePanes();
    return [
        ...(snapshots.includes("original") ? [] : [original]),
        ...(snapshots.includes("modified") ? [] : [modified]),
    ];
}

function toWireSelection(selection: {
    anchor: { line: number; character: number };
    active: { line: number; character: number };
}): IWireSelection {
    return {
        anchorLine: selection.anchor.line,
        anchorCharacter: selection.anchor.character,
        activeLine: selection.active.line,
        activeCharacter: selection.active.character,
    };
}
