import * as nodePath from "node:path";

import type * as vscode from "vscode";

import { equals } from "../../../base/common/arrays.ts";
import { cursorStyleFromApi, cursorStyleToApi } from "../../../editor/common/config/editorCursorStyle.ts";
import { type IRange, rangesEqual } from "../../../editor/common/core/iRange.ts";

import { implementsApi } from "./apiSurface.ts";
import { createFileDecorations } from "./extHostDecorations.ts";
import type { ExtHostTextDocument } from "./extHostDocuments.ts";
import { createLogOutputChannel, fixedInfoLogLevel, type IWindowLogLevel } from "./extHostOutputChannel.ts";
import { createProgressApi } from "./extHostProgress.ts";
import { snippetRanges } from "./extHostSnippetInsert.ts";
import { applyTextEditorEdit } from "./extHostTextEditorEdit.ts";
import { createExtHostTreeViews, type ITreeViewMembers } from "./extHostTreeViews.ts";
import {
    normalizeDecorationRanges,
    rangeFrom,
    serializeColor,
    serializeDecorationRenderOptions,
    toVscodeRange,
    toVscodeSelection,
    toWireSelection,
} from "./extHostTypeConverters.ts";
import { createMessageApi } from "./messageNamespace.ts";
import { createQuickInputApi } from "./quickInputNamespace.ts";
import type { AsRelativePath } from "./quickInputResource.ts";
import { createStatusBarMessage } from "./statusBarMessage.ts";
import { createTerminalNamespace, type ITerminalNamespace } from "./terminalNamespace.ts";
import { TextEditorRevealType } from "./textEditorRevealType.ts";
import { createUriHandlers } from "./uriHandlers.ts";
import type { IVscodeHostContext } from "./vscodeHostContext.ts";
import {
    ColorThemeKind,
    DisposableImpl,
    EventEmitter,
    LogLevel,
    NEVER_CANCELLED_TOKEN,
    Position,
    Selection,
    StatusBarAlignment,
    TabInputText,
    TabInputTextDiff,
    TextEditorCursorStyle,
    TextEditorLineNumbersStyle,
    Uri,
} from "./vscodeTypes.ts";
import { createWebviewNoopMembers } from "./webviewNoop.ts";
import {
    type IWireDialogFilter,
    type IWireEditorEdit,
    type IWireEditorLayout,
    type IWireEditorOptions,
    type IWireMarkdownString,
    type IWireSelection,
    type IWireShowTextDocumentResult,
    type IWireTabGroupSnapshot,
    type IWireTabSnapshot,
    parseWireColorTheme,
    parseWireEditorLayout,
    parseWireEditorPropertiesChanged,
    parseWireOpenDialogResult,
    parseWireSaveDialogResult,
    parseWireSelectionChangeKind,
    parseWireSelections,
    parseWireWindowStateFlag,
    type SerializedColor,
} from "./wireTypes.ts";

function makeListenerEvent<T>(listeners: ((e: T) => unknown)[]): vscode.Event<T> {
    return (listener: (e: T) => unknown, thisArgs?: unknown, disposables?: vscode.Disposable[]): vscode.Disposable => {
        const bound: (e: T) => unknown = thisArgs != null ? (e) => listener.call(thisArgs, e) : listener;
        listeners.push(bound);
        const disposable = new DisposableImpl(() => {
            const idx = listeners.indexOf(bound);
            if (idx >= 0) listeners.splice(idx, 1);
        });
        if (disposables !== undefined) disposables.push(disposable);
        return disposable;
    };
}

/** A single empty cursor at the document start: the selection of a fresh model (upstream 1:1). */
function isInitialSelection(selections: readonly IWireSelection[]): boolean {
    const [only] = selections;
    return (
        selections.length === 1 &&
        only.anchorLine === 0 &&
        only.anchorCharacter === 0 &&
        only.activeLine === 0 &&
        only.activeCharacter === 0
    );
}

function slugify(name: string, fallback: string): string {
    const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/gu, "-")
        .replace(/^-+|-+$/gu, "");
    return slug === "" ? fallback : slug;
}

/**
 * Upstream `ExtHostStatusBarEntry.ALLOWED_BACKGROUND_COLORS`. Upstream also puts the paired foreground in place of
 * `color`; here the bar paints an error/warning item with its kind's colors whatever `color` says, so it is not sent.
 */
const ALLOWED_STATUS_BAR_BACKGROUNDS: ReadonlySet<string> = new Set([
    "statusBarItem.errorBackground",
    "statusBarItem.warningBackground",
]);

export function slugifyChannelName(name: string): string {
    return slugify(name, "channel");
}

/**
 * `terminals` is passed when `vscode.tasks` shares terminals with `window` (pty `CustomExecution`);
 * `treeViews` — when a row's command must reach the extension's own commands (`vscode.commands`).
 */
export function createWindowNamespace(
    ctx: IVscodeHostContext,
    terminals: ITerminalNamespace = createTerminalNamespace(ctx.rpc),
    treeViews: ITreeViewMembers = createExtHostTreeViews(ctx.rpc, {
        executeCommand: (id, ...args) => ctx.rpc.request("commands.executeCommand", { id, args }),
        owner: ctx.owner,
    }),
    asRelativePath?: AsRelativePath,
    getWorkspaceFolders: () => readonly vscode.WorkspaceFolder[] | undefined = () => undefined,
    windowLogLevel: IWindowLogLevel = fixedInfoLogLevel,
): typeof vscode.window {
    const { rpc, registry, owner } = ctx;

    const quickInput = createQuickInputApi(rpc, asRelativePath);
    const messages = createMessageApi(rpc);
    const progressApi = createProgressApi(rpc);

    let activeEditorUri: string | null = null;
    /** null until the first meta that carries a group. */
    let activeEditorGroupId: number | null = null;
    let nextStatusBarItemHandle = 1;
    let activeSelections: readonly IWireSelection[] = [];
    /** Single source of `visibleTextEditors`/`tabGroups`/`viewColumn`: API events come from diffing snapshots. */
    let layout: IWireEditorLayout = { groups: [] };
    const selectionsByEditor = new Map<string, readonly IWireSelection[]>();
    /** Kept while the tab lives: a hidden editor keeps its last value, as upstream. Converted once, read often. */
    const visibleRangesByEditor = new Map<string, readonly vscode.Range[]>();
    /**
     * What the host last reported, with the extension's own assignments on top until the host applies them (upstream
     * `ExtHostTextEditorOptions`). Kept while the tab lives, as the visible ranges.
     */
    const optionsByEditor = new Map<string, Partial<IWireEditorOptions>>();
    /** Their selection event waits for `editor.activeEditorChanged` (see {@link announceRestoredSelections}). */
    const pendingRestoredSelections = new Map<
        string,
        { readonly uri: string; readonly groupId: number; readonly selections: readonly IWireSelection[] }
    >();
    /**
     * Keyed by groupId, not viewColumn: columns are renumbered when groups collapse, and
     * an editor must survive renumbering (AS-9). One file in two groups is two editors (AS-7).
     */
    const editorCache = new Map<number, Map<string, vscode.TextEditor>>();
    const activeEditorListeners: ((editor: vscode.TextEditor | undefined) => void)[] = [];
    const visibleEditorsListeners: ((editors: readonly vscode.TextEditor[]) => void)[] = [];
    const viewColumnListeners: ((e: vscode.TextEditorViewColumnChangeEvent) => void)[] = [];
    const tabsListeners: ((e: vscode.TabChangeEvent) => void)[] = [];
    const tabGroupsListeners: ((e: vscode.TabGroupChangeEvent) => void)[] = [];
    const selectionListeners: ((e: vscode.TextEditorSelectionChangeEvent) => void)[] = [];
    const visibleRangesListeners: ((e: vscode.TextEditorVisibleRangesChangeEvent) => void)[] = [];
    const optionsListeners: ((e: vscode.TextEditorOptionsChangeEvent) => void)[] = [];
    const colorThemeListeners: ((e: vscode.ColorTheme) => void)[] = [];
    /** Seeded with Dark, the VS Code default: `activeColorTheme.kind` is read unchecked before the first `window.themeChanged`. */
    let activeColorTheme: vscode.ColorTheme = { kind: ColorThemeKind.Dark };

    // The host knows a decoration type only by its number.
    let nextDecorationKey = 1;
    const decorationTypeKeys = new WeakMap<vscode.TextEditorDecorationType, number>();

    function selectionKey(groupId: number, uri: string): string {
        return `${String(groupId)}:${uri}`;
    }

    function layoutGroup(groupId: number): IWireTabGroupSnapshot | null {
        return layout.groups.find((group) => group.groupId === groupId) ?? null;
    }

    function effectiveActiveGroupId(): number {
        if (activeEditorGroupId !== null) return activeEditorGroupId;
        return layout.groups.find((group) => group.isActive)?.groupId ?? 1;
    }

    /** The selection cache is already up to date when this is called. */
    function fireSelectionChanged(
        uri: string,
        groupId: number,
        selections: readonly IWireSelection[],
        kind: vscode.TextEditorSelectionChangeKind | undefined,
    ): void {
        const editor = getEditorFor(registry.getOrCreate(Uri.parse(uri)), groupId);
        const event: vscode.TextEditorSelectionChangeEvent = {
            textEditor: editor,
            selections: selections.map(toVscodeSelection),
            kind,
        };
        for (const listener of [...selectionListeners]) listener(event);
    }

    /**
     * Upstream fires `onDidChangeTextEditorSelection` for a tab that becomes visible with a selection
     * other than 1:1 (`restoreState` replaces a fresh model's 1:1). For the active group's editor it fires
     * after `onDidChangeActiveTextEditor`: Claude Code filters by `e.textEditor === activeTextEditor`.
     */
    function announceRestoredSelections(previous: IWireEditorLayout, next: IWireEditorLayout): void {
        pendingRestoredSelections.clear();
        const wasVisible = new Set(visiblePairs(previous));
        for (const group of next.groups) {
            const active = group.tabs.find((tab) => tab.isActive);
            if (active?.kind !== "text") continue;
            const key = selectionKey(group.groupId, active.uri);
            const selections = selectionsByEditor.get(key);
            if (wasVisible.has(key) || selections === undefined || isInitialSelection(selections)) continue;
            if (group.isActive)
                pendingRestoredSelections.set(key, { uri: active.uri, groupId: group.groupId, selections });
            else fireSelectionChanged(active.uri, group.groupId, selections, undefined);
        }
    }

    rpc.handleNotification("editor.activeEditorChanged", (params) => {
        const meta: {
            uri: string | null;
            languageId?: string | null;
            isDirty?: boolean;
            encoding?: string | null;
            eol?: number | null;
            selection?: IWireSelection | null;
            groupId?: number | null;
        } = params;
        activeEditorUri = meta.uri;
        activeEditorGroupId = typeof meta.groupId === "number" ? meta.groupId : null;
        activeSelections = meta.selection == null ? [] : [meta.selection];
        let editor: vscode.TextEditor | undefined;
        if (meta.uri != null) {
            const doc = registry.upsertMeta({
                uri: meta.uri,
                languageId: meta.languageId ?? undefined,
                isDirty: meta.isDirty,
                encoding: meta.encoding ?? undefined,
                eol: meta.eol === 1 || meta.eol === 2 ? meta.eol : undefined,
            });
            editor = getEditorFor(doc, effectiveActiveGroupId());
        }
        for (const listener of [...activeEditorListeners]) {
            listener(editor);
        }
        // Stryker disable next-line StringLiteral: fallback for a missing uri; any non-uri key matches no tab
        const restored = pendingRestoredSelections.get(selectionKey(effectiveActiveGroupId(), meta.uri ?? ""));
        if (restored !== undefined)
            fireSelectionChanged(restored.uri, restored.groupId, restored.selections, undefined);
        pendingRestoredSelections.clear();
    });

    // The active editor did not change (otherwise `editor.activeEditorChanged` would arrive): update only the cache.
    rpc.handleNotification("editor.selectionChanged", (params) => {
        const p: { uri?: unknown; selections?: unknown; groupId?: unknown; kind?: unknown } = params;
        if (typeof p.uri !== "string") return;
        const selections = parseWireSelections(p.selections);
        const groupId = typeof p.groupId === "number" ? p.groupId : effectiveActiveGroupId();
        selectionsByEditor.set(selectionKey(groupId, p.uri), selections);
        if (p.uri === activeEditorUri && groupId === effectiveActiveGroupId()) activeSelections = selections;
        // The cache is updated BEFORE dispatch: listeners read `editor.selections`.
        fireSelectionChanged(p.uri, groupId, selections, parseWireSelectionChangeKind(p.kind));
    });

    /**
     * Upstream `$acceptEditorPropertiesChanged`: every value is applied before the first event, options fire before the
     * visible ranges. The host sends options only when they changed; unchanged ranges fire nothing.
     */
    rpc.handleNotification("editor.propertiesChanged", (params) => {
        const parsed = parseWireEditorPropertiesChanged(params);
        if (parsed === null) return;
        const key = selectionKey(parsed.groupId, parsed.uri);
        const textEditor = (): vscode.TextEditor =>
            getEditorFor(registry.getOrCreate(Uri.parse(parsed.uri)), parsed.groupId);
        if (parsed.options !== undefined) optionsByEditor.set(key, parsed.options);
        const visibleRanges =
            parsed.visibleRanges === undefined ||
            equals(visibleRangesByEditor.get(key), parsed.visibleRanges, rangesEqual)
                ? undefined
                : parsed.visibleRanges.map(toVscodeRange);
        if (visibleRanges !== undefined) visibleRangesByEditor.set(key, visibleRanges);

        if (parsed.options !== undefined) {
            const editor = textEditor();
            const event: vscode.TextEditorOptionsChangeEvent = {
                textEditor: editor,
                options: resolvedOptions(parsed.groupId, editor.document),
            };
            for (const listener of [...optionsListeners]) listener(event);
        }
        if (visibleRanges !== undefined) {
            const event: vscode.TextEditorVisibleRangesChangeEvent = { textEditor: textEditor(), visibleRanges };
            for (const listener of [...visibleRangesListeners]) listener(event);
        }
    });

    // Upstream `ExtHostWindow`: the seed and every later change come as the same two messages; one event per property
    // that actually changed, with the full state.
    // Frozen and replaced on every change: the object an extension holds is a snapshot it cannot write to.
    let windowState: vscode.WindowState = Object.freeze({ focused: true, active: true });
    const windowStateEmitter = new EventEmitter<vscode.WindowState>();
    /** Never fires: there are no notebook editors. */
    const noNotebookEditorEvent = new EventEmitter<never>().event;
    function onDidChangeWindowProperty(property: keyof vscode.WindowState, value: boolean | null): void {
        if (value === null || value === windowState[property]) return;
        windowState = Object.freeze({ ...windowState, [property]: value });
        windowStateEmitter.fire(windowState);
    }
    rpc.handleNotification("window.focusChanged", (params) => {
        onDidChangeWindowProperty("focused", parseWireWindowStateFlag(params, "focused"));
    });
    rpc.handleNotification("window.activeChanged", (params) => {
        onDidChangeWindowProperty("active", parseWireWindowStateFlag(params, "active"));
    });

    // Fire on EVERY message, even when the kind stays the same (Dark+ → Abyss): upstream
    // documents the event as "the theme changed OR was modified".
    rpc.handleNotification("window.themeChanged", (params) => {
        const parsed = parseWireColorTheme(params);
        if (parsed === null) return;
        activeColorTheme = { kind: parsed.kind };
        for (const listener of [...colorThemeListeners]) listener(activeColorTheme);
    });

    rpc.handleNotification("editor.layoutChanged", (params) => {
        const parsed = parseWireEditorLayout(params);
        if (parsed === null) return;
        const previous = layout;
        layout = parsed;
        applyLayoutDiff(previous, parsed);
    });

    function tabKeys(
        snapshot: IWireEditorLayout,
    ): Map<string, { group: IWireTabGroupSnapshot; tab: IWireTabSnapshot }> {
        const keys = new Map<string, { group: IWireTabGroupSnapshot; tab: IWireTabSnapshot }>();
        for (const group of snapshot.groups) {
            for (const tab of group.tabs) {
                keys.set(selectionKey(group.groupId, tab.uri), { group, tab });
            }
        }
        return keys;
    }

    function visiblePairs(snapshot: IWireEditorLayout): string[] {
        return visibleDocuments(snapshot).map(({ groupId, uri }) => selectionKey(groupId, uri));
    }

    /** Upstream treats a diff as two editors: a diff tab yields the documents of both sides. */
    function visibleDocuments(snapshot: IWireEditorLayout): { groupId: number; uri: string }[] {
        const visible: { groupId: number; uri: string }[] = [];
        for (const group of snapshot.groups) {
            const active = group.tabs.find((tab) => tab.isActive);
            if (active?.kind === "text") visible.push({ groupId: group.groupId, uri: active.uri });
            if (active?.kind === "diff") {
                for (const uri of active.sideEditors ?? []) visible.push({ groupId: group.groupId, uri });
            }
        }
        return visible;
    }

    function applyLayoutDiff(previous: IWireEditorLayout, next: IWireEditorLayout): void {
        const prevTabs = tabKeys(previous);
        const nextTabs = tabKeys(next);

        for (const group of next.groups) {
            for (const tab of group.tabs) {
                if (tab.selections !== undefined) {
                    selectionsByEditor.set(selectionKey(group.groupId, tab.uri), tab.selections);
                }
                seedVisibleRanges(group.groupId, tab.uri, tab.visibleRanges);
                tab.sideEditors?.forEach((uri, i) => {
                    seedVisibleRanges(group.groupId, uri, tab.sideVisibleRanges?.[i]);
                });
            }
        }

        // A stale extension reference to an editor of a dead group gets viewColumn === undefined, not a TypeError.
        const aliveGroups = new Set(next.groups.map((group) => group.groupId));
        // The sides of a diff tab are not tabs themselves, but their editors live as long as they are visible.
        const visibleNext = new Set(visiblePairs(next));
        for (const [groupId, editors] of [...editorCache]) {
            if (!aliveGroups.has(groupId)) {
                editorCache.delete(groupId);
                continue;
            }
            for (const uri of [...editors.keys()]) {
                const key = selectionKey(groupId, uri);
                if (!nextTabs.has(key) && !visibleNext.has(key)) editors.delete(uri);
            }
        }
        for (const key of [...selectionsByEditor.keys()]) {
            if (!nextTabs.has(key)) selectionsByEditor.delete(key);
        }
        for (const byEditor of [visibleRangesByEditor, optionsByEditor]) {
            for (const key of [...byEditor.keys()]) {
                if (!nextTabs.has(key) && !visibleNext.has(key)) byEditor.delete(key);
            }
        }

        const prevGroups = new Map(previous.groups.map((group) => [group.groupId, group]));
        const openedGroups = next.groups.filter((group) => !prevGroups.has(group.groupId));
        const closedGroups = previous.groups.filter((group) => !aliveGroups.has(group.groupId));
        const changedGroups = next.groups.filter((group) => {
            const before = prevGroups.get(group.groupId);
            return (
                before !== undefined && (before.isActive !== group.isActive || before.viewColumn !== group.viewColumn)
            );
        });
        if (openedGroups.length > 0 || closedGroups.length > 0 || changedGroups.length > 0) {
            const event: vscode.TabGroupChangeEvent = {
                opened: openedGroups.map(makeTabGroup),
                closed: closedGroups.map(makeTabGroup),
                changed: changedGroups.map(makeTabGroup),
            };
            for (const listener of [...tabGroupsListeners]) listener(event);
        }

        const openedTabs: vscode.Tab[] = [];
        const closedTabs: vscode.Tab[] = [];
        const changedTabs: vscode.Tab[] = [];
        for (const [key, { group, tab }] of nextTabs) {
            const before = prevTabs.get(key);
            if (before === undefined) openedTabs.push(makeTab(group, tab));
            else if (
                before.tab.isActive !== tab.isActive ||
                before.tab.isDirty !== tab.isDirty ||
                before.tab.label !== tab.label
            ) {
                changedTabs.push(makeTab(group, tab));
            }
        }
        for (const [key, { group, tab }] of prevTabs) {
            if (!nextTabs.has(key)) closedTabs.push(makeTab(group, tab));
        }
        if (openedTabs.length > 0 || closedTabs.length > 0 || changedTabs.length > 0) {
            const event: vscode.TabChangeEvent = {
                opened: openedTabs,
                closed: closedTabs,
                changed: changedTabs,
            };
            for (const listener of [...tabsListeners]) listener(event);
        }

        const prevVisible = visiblePairs(previous);
        const nextVisible = visiblePairs(next);
        if (prevVisible.length !== nextVisible.length || prevVisible.some((pair, i) => pair !== nextVisible[i])) {
            const editors = windowNs.visibleTextEditors;
            for (const listener of [...visibleEditorsListeners]) listener(editors);
        }
        announceRestoredSelections(previous, next);

        for (const group of next.groups) {
            const before = prevGroups.get(group.groupId);
            if (before === undefined || before.viewColumn === group.viewColumn) continue;
            // Upstream fires for the group's visible editors: a background tab has no editor there.
            for (const { uri } of visibleDocuments({ groups: [group] })) {
                const event: vscode.TextEditorViewColumnChangeEvent = {
                    textEditor: getEditorFor(registry.getOrCreate(Uri.parse(uri)), group.groupId),
                    viewColumn: group.viewColumn,
                };
                for (const listener of [...viewColumnListeners]) listener(event);
            }
        }
    }

    /**
     * The snapshot only starts an editor off: an extension reads its ranges in `onDidChangeActiveTextEditor`, before
     * `editor.propertiesChanged`. A known value is changed only by that message, which fires the event.
     */
    function seedVisibleRanges(groupId: number, uri: string, ranges: readonly IRange[] | undefined): void {
        const key = selectionKey(groupId, uri);
        if (ranges !== undefined && !visibleRangesByEditor.has(key))
            visibleRangesByEditor.set(key, ranges.map(toVscodeRange));
    }

    /**
     * Upstream's getter is always resolved: vsc-python-indent computes the next indent from `tabSize`. Until the host
     * reports, the tab's indentation and the configured style. Deviation: Diode always draws plain line numbers, the
     * style is only read from the settings.
     */
    function resolvedOptions(groupId: number, document: vscode.TextDocument): vscode.TextEditorOptions {
        const uri = document.uri.toString();
        const tab = layoutGroup(groupId)?.tabs.find((candidate) => candidate.uri === uri);
        const options: Partial<IWireEditorOptions> = {
            ...(tab?.tabSize === undefined ? {} : { tabSize: tab.tabSize }),
            ...(tab?.insertSpaces === undefined ? {} : { insertSpaces: tab.insertSpaces }),
            // Deviation: an unset `editor.cursorStyle` leaves the terminal's own shape on screen, yet reads as `Line`.
            cursorStyle:
                cursorStyleToApi(ctx.configStore.get("editor.cursorStyle", undefined, document.languageId)) ??
                TextEditorCursorStyle.Line,
            ...optionsByEditor.get(selectionKey(groupId, uri)),
        };
        return {
            ...options,
            // Diode's indent size is its tab size.
            ...(options.tabSize === undefined ? {} : { indentSize: options.tabSize }),
            lineNumbers: lineNumbersToApi(ctx.configStore.get("editor.lineNumbers", undefined, document.languageId)),
        };
    }

    function getEditorFor(doc: ExtHostTextDocument, groupId: number): vscode.TextEditor {
        let groupEditors = editorCache.get(groupId);
        if (groupEditors === undefined) {
            groupEditors = new Map();
            editorCache.set(groupId, groupEditors);
        }
        const key = doc.uri.toString();
        const cached = groupEditors.get(key);
        if (cached !== undefined) return cached;
        const editor = makeEditorProxy(doc, groupId);
        groupEditors.set(key, editor);
        return editor;
    }

    /** A non-text tab or a diff without resource sides gives `undefined`, like vscode's `TabInputUnknown`. */
    function tabInputOf(tab: IWireTabSnapshot): TabInputText | TabInputTextDiff | undefined {
        if (tab.kind === "text") return new TabInputText(Uri.parse(tab.uri));
        if (tab.kind === "diff" && tab.original !== undefined && tab.modified !== undefined) {
            return new TabInputTextDiff(Uri.parse(tab.original), Uri.parse(tab.modified));
        }
        return undefined;
    }

    /** Kept outside `Tab` so the extension does not see internal fields. */
    const tabAddress = new WeakMap<vscode.Tab, { groupId: number; uri: string }>();

    function makeTab(group: IWireTabGroupSnapshot, tab: IWireTabSnapshot): vscode.Tab {
        return makeTabGroup(group).tabs[group.tabs.indexOf(tab)];
    }

    function makeTabGroup(group: IWireTabGroupSnapshot): vscode.TabGroup {
        const tabs = group.tabs.map((tab) => makeTabOnly(group, tab, () => tabGroup));
        const tabGroup: vscode.TabGroup = {
            isActive: group.isActive,
            viewColumn: group.viewColumn,
            activeTab: tabs.find((tab) => tab.isActive),
            tabs,
        };
        return tabGroup;
    }

    /** Lazy `group` back-reference, as in upstream `extHostEditorTabs`. */
    function makeTabOnly(
        group: IWireTabGroupSnapshot,
        tab: IWireTabSnapshot,
        owner: () => vscode.TabGroup,
    ): vscode.Tab {
        const result: vscode.Tab = {
            label: tab.label,
            input: tabInputOf(tab),
            isActive: tab.isActive,
            isDirty: tab.isDirty,
            isPinned: false,
            isPreview: false,
            get group() {
                return owner();
            },
        };
        tabAddress.set(result, { groupId: group.groupId, uri: tab.uri });
        return result;
    }

    function editorSelections(groupId: number, uri: string): readonly IWireSelection[] {
        if (uri === activeEditorUri && groupId === effectiveActiveGroupId()) return activeSelections;
        return selectionsByEditor.get(selectionKey(groupId, uri)) ?? [];
    }

    function pushSelections(
        document: ExtHostTextDocument,
        groupId: number,
        selections: readonly vscode.Selection[],
    ): void {
        const wire = selections.map(toWireSelection);
        if (wire.length === 0) return;
        selectionsByEditor.set(selectionKey(groupId, document.uri.toString()), wire);
        if (document.uri.toString() === activeEditorUri && groupId === effectiveActiveGroupId()) {
            activeSelections = wire;
        }
        rpc.notify("editor.setSelection", { uri: document.uri.toString(), selections: wire, groupId });
    }

    function makeEditorProxy(document: ExtHostTextDocument, groupId: number): vscode.TextEditor {
        const primarySelection = (): vscode.Selection => {
            const primary = editorSelections(groupId, document.uri.toString()).at(0);
            if (primary === undefined) {
                return new Selection(new Position(0, 0), new Position(0, 0));
            }
            return toVscodeSelection(primary);
        };
        // A closed tab drops the editor from the cache; a reopened one is another object, as upstream.
        const isEditorClosed = (): boolean =>
            document.isClosed || editorCache.get(groupId)?.get(document.uri.toString()) !== editorProxy;
        const setOptions = (patch: vscode.TextEditorOptions): void => {
            const normalized: { -readonly [K in keyof IWireEditorOptions]?: IWireEditorOptions[K] } = {};
            // As upstream `_validateTabSize`: a value that is not a number (absent and `"auto"` included) is no change.
            // Diode's indent size is its tab size: an explicit tab size wins.
            const tabSize = normalizeTabSize(patch.tabSize) ?? normalizeIndentSize(patch.indentSize);
            if (tabSize !== undefined) normalized.tabSize = tabSize;
            if (patch.insertSpaces !== undefined) {
                normalized.insertSpaces = normalizeInsertSpaces(patch.insertSpaces);
            }
            // As upstream `_setOptions`: only a change goes out, so a read-modify-write of
            // `options` for `tabSize` does not pin the configured style as an override.
            if (
                cursorStyleFromApi(patch.cursorStyle) !== undefined &&
                patch.cursorStyle !== resolvedOptions(groupId, document).cursorStyle
            ) {
                normalized.cursorStyle = patch.cursorStyle;
            }
            if (Object.keys(normalized).length === 0) return;
            // Read back at once, as upstream; the host's report of the applied values replaces it.
            const key = selectionKey(groupId, document.uri.toString());
            optionsByEditor.set(key, { ...optionsByEditor.get(key), ...normalized });
            void rpc.request("editor.setOptions", { ...normalized, uri: document.uri.toString(), groupId });
        };
        const editorData: vscode.TextEditor = {
            /**
             * Live, as upstream's `ExtHostTextEditorOptions`: vscodevim writes `options.lineNumbers` and
             * `options.cursorStyle` in place, so each member reads the editor and its write applies.
             */
            get options(): vscode.TextEditorOptions {
                const resolve = (): vscode.TextEditorOptions => resolvedOptions(groupId, document);
                return new Proxy(resolve(), {
                    get: (_target, key) => Reflect.get(resolve(), key) as unknown,
                    set: (_target, key, value: unknown): boolean => {
                        setOptions({ [key]: value });
                        return true;
                    },
                    has: (_target, key) => key in resolve(),
                    ownKeys: () => Reflect.ownKeys(resolve()),
                    getOwnPropertyDescriptor: (_target, key) => Reflect.getOwnPropertyDescriptor(resolve(), key),
                });
            },
            document,
            /** Read from the current snapshot: renumbering does not break the object (AS-9). */
            get viewColumn(): number | undefined {
                return layoutGroup(groupId)?.viewColumn;
            },
            get selection(): vscode.Selection {
                return primarySelection();
            },
            set selection(value: vscode.Selection) {
                pushSelections(document, groupId, [value]);
            },
            get visibleRanges(): readonly vscode.Range[] {
                return visibleRangesByEditor.get(selectionKey(groupId, document.uri.toString())) ?? [];
            },
            get selections(): readonly vscode.Selection[] {
                const all = editorSelections(groupId, document.uri.toString());
                if (all.length === 0) return [primarySelection()];
                return all.map(toVscodeSelection);
            },
            set selections(value: readonly vscode.Selection[]) {
                pushSelections(document, groupId, value);
            },
            edit: (
                callback: (editBuilder: vscode.TextEditorEdit) => void,
                options?: { undoStopBefore: boolean; undoStopAfter: boolean },
            ): Thenable<boolean> =>
                applyTextEditorEdit(document, isEditorClosed(), callback, options, (params) =>
                    rpc.request("editor.applyEdit", params),
                ),
            // Upstream `insertSnippet`: the core parses the template (`editor/contrib/snippet`).
            insertSnippet: (
                snippet: vscode.SnippetString,
                location?: vscode.Position | vscode.Range | readonly vscode.Position[] | readonly vscode.Range[],
                options?: {
                    readonly undoStopBefore: boolean;
                    readonly undoStopAfter: boolean;
                    readonly keepWhitespace?: boolean;
                },
            ): Thenable<boolean> => {
                if (isEditorClosed()) {
                    return Promise.reject(new Error("TextEditor#insertSnippet not possible on closed editors"));
                }
                return rpc.request("editor.insertSnippet", {
                    uri: document.uri.toString(),
                    groupId,
                    version: document.version,
                    template: snippet.value,
                    ranges: snippetRanges(location, editorData.selections).map((range) => {
                        const { start, end } = document.validateRange(range);
                        return {
                            start: { line: start.line, character: start.character },
                            end: { line: end.line, character: end.character },
                        };
                    }),
                    ...(options?.undoStopBefore === false ? { undoStopBefore: false } : {}),
                    ...(options?.undoStopAfter === false ? { undoStopAfter: false } : {}),
                    ...(options?.keepWhitespace === true ? { keepWhitespace: true } : {}),
                });
            },
            setDecorations: (
                decorationType: vscode.TextEditorDecorationType,
                rangesOrOptions: readonly vscode.Range[] | readonly vscode.DecorationOptions[],
            ): void => {
                const key = decorationTypeKeys.get(decorationType);
                if (key === undefined) return;
                rpc.notify("editor.setDecorations", {
                    key,
                    uri: document.uri.toString(),
                    ranges: normalizeDecorationRanges(rangesOrOptions),
                    groupId,
                });
            },
            // Upstream `_runOnProxy`: a disposed editor only warns, the extension's command carries on.
            revealRange: (range: vscode.Range, revealType?: vscode.TextEditorRevealType): void => {
                const wireRange = rangeFrom(range);
                if (wireRange === null || isEditorClosed()) return;
                rpc.notify("editor.revealRange", {
                    uri: document.uri.toString(),
                    groupId,
                    range: wireRange,
                    revealType: revealType ?? TextEditorRevealType.Default,
                });
            },
            // Upstream `$tryShowEditor`/`$tryHideEditor`: nothing for a closed editor, no error reaches the extension.
            show: (column?: vscode.ViewColumn): void => {
                if (isEditorClosed()) return;
                rpc.request("editor.showTextDocument", {
                    uri: document.uri.toString(),
                    ...(column !== undefined ? { viewColumn: column } : {}),
                    preserveFocus: false,
                }).catch(ignoreHostFailure);
            },
            hide: (): void => {
                if (isEditorClosed()) return;
                rpc.request("editor.closeTabs", { tabs: [{ groupId, uri: document.uri.toString() }] }).catch(
                    ignoreHostFailure,
                );
            },
        };
        const editorProxy: vscode.TextEditor = new Proxy(editorData, {
            set: (target, prop, value): boolean => {
                if (prop === "options") {
                    if (typeof value !== "object" || value === null) return false;
                    setOptions(value as vscode.TextEditorOptions);
                    return true;
                }
                if (prop === "selection") {
                    target.selection = value as vscode.Selection;
                    return true;
                }
                if (prop === "selections") {
                    target.selections = value as readonly vscode.Selection[];
                    return true;
                }
                return false;
            },
        });
        return editorProxy;
    }

    // Nothing goes over the wire until the item is shown: in VS Code `createStatusBarItem` does NOT show
    // the item. Deviation: `accessibilityInformation` has no effect.
    /** Upstream `MarkdownString.from`, reduced to what the bar reads. */
    const tooltipWire = (value: unknown): { tooltip?: string | IWireMarkdownString } => {
        if (typeof value === "string") return { tooltip: value };
        const markdown = value as Partial<vscode.MarkdownString> | null | undefined;
        if (typeof markdown?.value !== "string") return {};
        return {
            tooltip: {
                value: markdown.value,
                ...(markdown.isTrusted === undefined ? {} : { isTrusted: markdown.isTrusted }),
                ...(markdown.supportThemeIcons === undefined ? {} : { supportThemeIcons: markdown.supportThemeIcons }),
            },
        };
    };

    const createStatusBarItem = (
        idOrAlignment?: string | vscode.StatusBarAlignment,
        alignmentOrPriority?: vscode.StatusBarAlignment | number,
        priorityArg?: number,
    ): vscode.StatusBarItem => {
        const withId = typeof idOrAlignment === "string";
        const explicitId = withId ? idOrAlignment : undefined;
        const alignment = (withId ? alignmentOrPriority : idOrAlignment) as vscode.StatusBarAlignment | undefined;
        const priority = withId ? priorityArg : alignmentOrPriority;
        const handle = nextStatusBarItemHandle++;
        // Nominally different enums with the same values: compare as numbers.
        const side: "left" | "right" =
            (alignment as number | undefined) === (StatusBarAlignment.Right as number) ? "right" : "left";

        let text = "";
        let name: string | undefined;
        let command: string | vscode.Command | undefined;
        let color: string | vscode.ThemeColor | undefined;
        let tooltip: string | vscode.MarkdownString | undefined;
        let backgroundColor: vscode.ThemeColor | undefined;
        let visible = false;
        let disposed = false;

        /**
         * The id derives from the name so that hiding the item survives a restart. The owner (`<owner>.<id>`,
         * as `asStatusBarItemIdentifier`) is captured here: it is gone by the time of `name =`.
         */
        const fallbackId = `item-${String(handle)}`;
        const prefix = owner.current === undefined ? "" : `${owner.current}.`;
        const currentId = (): string =>
            prefix + (explicitId ?? (name !== undefined ? slugify(name, fallbackId) : fallbackId));

        const commandWire = (): { command?: string; arguments?: readonly unknown[] } => {
            if (typeof command === "string") return { command };
            if (command === undefined) return {};
            return {
                command: command.command,
                ...(Array.isArray(command.arguments) ? { arguments: command.arguments } : {}),
            };
        };

        const colorWire = (): { color?: SerializedColor; backgroundColor?: SerializedColor } => {
            const serialized = serializeColor(color);
            return {
                ...(serialized === undefined ? {} : { color: serialized }),
                ...(backgroundColor === undefined ? {} : { backgroundColor: { $themeColor: backgroundColor.id } }),
            };
        };

        const push = (): void => {
            if (disposed || !visible) return;
            rpc.notify("window.statusBarItem.update", {
                handle,
                id: currentId(),
                alignment: side,
                ...(Number.isFinite(priority) ? { priority } : {}),
                text,
                ...(name !== undefined ? { name } : {}),
                ...commandWire(),
                ...colorWire(),
                ...tooltipWire(tooltip),
            });
        };

        const unpush = (): void => {
            if (!visible) return;
            visible = false;
            rpc.notify("window.statusBarItem.dispose", { handle });
        };

        // Upstream `extHostStatusBar`: the public id is the explicit one or the extension id, not the wire id.
        const publicId = explicitId ?? owner.current ?? "";
        const item: vscode.StatusBarItem = {
            get id(): string {
                return publicId;
            },
            get alignment(): vscode.StatusBarAlignment {
                return alignment ?? StatusBarAlignment.Left;
            },
            get priority(): number | undefined {
                return priority;
            },
            get name(): string | undefined {
                return name;
            },
            set name(value: string | undefined) {
                name = value;
                push();
            },
            get text(): string {
                return text;
            },
            set text(value: string) {
                text = value;
                push();
            },
            get command(): string | vscode.Command | undefined {
                return command;
            },
            set command(value: string | vscode.Command | undefined) {
                command = value;
                push();
            },
            get color(): string | vscode.ThemeColor | undefined {
                return color;
            },
            set color(value: string | vscode.ThemeColor | undefined) {
                color = value;
                push();
            },
            // Upstream serializes on every update: mutating the MarkdownString later reaches the bar only with the next one.
            get tooltip(): string | vscode.MarkdownString | undefined {
                return tooltip;
            },
            set tooltip(value: string | vscode.MarkdownString | undefined) {
                tooltip = value;
                push();
            },
            get backgroundColor(): vscode.ThemeColor | undefined {
                return backgroundColor;
            },
            // Upstream setter: a color other than the error/warning background is dropped, the bar ignores it.
            set backgroundColor(value: vscode.ThemeColor | undefined) {
                // An object with an id, as upstream; not via `themeColorIdOf`: it would pull color parsing into the
                // extension host chunk, over its budget of modules shared with the main bundle.
                const id = (value as { id?: unknown } | null | undefined)?.id;
                const allowed = typeof id === "string" && ALLOWED_STATUS_BAR_BACKGROUNDS.has(id);
                backgroundColor = allowed ? value : undefined;
                push();
            },
            accessibilityInformation: undefined,
            show: (): void => {
                if (disposed || visible) return;
                visible = true;
                push();
            },
            // No `disposed` check needed: `unpush` is silent on a hidden item, and `show`/`push` are inert after dispose.
            hide: (): void => {
                unpush();
            },
            dispose: (): void => {
                unpush();
                disposed = true;
            },
        };
        return item;
    };

    const windowNs = {
        // There are no webviews, but without these members an extension with a chat panel failed activation entirely.
        ...createWebviewNoopMembers(rpc),
        registerTreeDataProvider: treeViews.registerTreeDataProvider,
        createTreeView: treeViews.createTreeView,

        createStatusBarItem,
        // The message item has no owner: its id has no extension prefix.
        setStatusBarMessage: createStatusBarMessage(() =>
            owner.runAs(undefined, () =>
                createStatusBarItem("status.extensionMessage", StatusBarAlignment.Left, Number.MIN_VALUE),
            ),
        ),

        get activeTextEditor(): vscode.TextEditor | undefined {
            if (activeEditorUri === null) return undefined;
            return getEditorFor(registry.getOrCreate(Uri.parse(activeEditorUri)), effectiveActiveGroupId());
        },

        // An empty snapshot (before the first layoutChanged) degrades to "active editor only".
        get visibleTextEditors(): readonly vscode.TextEditor[] {
            if (layout.groups.length === 0) {
                if (activeEditorUri === null) return [];
                return [getEditorFor(registry.getOrCreate(Uri.parse(activeEditorUri)), effectiveActiveGroupId())];
            }
            return visibleDocuments(layout).map(({ groupId, uri }) =>
                getEditorFor(registry.getOrCreate(Uri.parse(uri)), groupId),
            );
        },

        // Upstream `getState()`: the snapshot current at the read — a saved `window.state` does not follow later
        // changes, `window.state.focused` read again does.
        get state(): vscode.WindowState {
            return windowState;
        },

        onDidChangeActiveTextEditor: (
            listener: (e: vscode.TextEditor | undefined) => unknown,
            thisArgs?: unknown,
            disposables?: vscode.Disposable[],
        ): vscode.Disposable => {
            const bound: (e: vscode.TextEditor | undefined) => unknown =
                thisArgs != null ? (e) => listener.call(thisArgs, e) : listener;
            activeEditorListeners.push(bound);
            const disposable = new DisposableImpl(() => {
                const idx = activeEditorListeners.indexOf(bound);
                if (idx >= 0) activeEditorListeners.splice(idx, 1);
            });
            if (disposables !== undefined) disposables.push(disposable);
            return disposable;
        },

        // A selection set by the extension itself is not echoed back: the echo guard lives on the host side.
        onDidChangeTextEditorSelection: makeListenerEvent(selectionListeners),
        onDidChangeTextEditorVisibleRanges: makeListenerEvent(visibleRangesListeners),
        onDidChangeTextEditorOptions: makeListenerEvent(optionsListeners),

        get activeColorTheme(): vscode.ColorTheme {
            return activeColorTheme;
        },
        onDidChangeActiveColorTheme: makeListenerEvent(colorThemeListeners),

        onDidChangeWindowState: windowStateEmitter.event,

        // Cast to the d.ts overloads: one implementation serves all four.
        showErrorMessage: messages.showErrorMessage as typeof vscode.window.showErrorMessage,
        showWarningMessage: messages.showWarningMessage as typeof vscode.window.showWarningMessage,
        showInformationMessage: messages.showInformationMessage as typeof vscode.window.showInformationMessage,

        createTextEditorDecorationType: (options: vscode.DecorationRenderOptions): vscode.TextEditorDecorationType => {
            const key = nextDecorationKey++;
            const type: vscode.TextEditorDecorationType = {
                key: String(key),
                dispose: (): void => {
                    rpc.notify("window.disposeTextEditorDecorationType", { key });
                },
            };
            decorationTypeKeys.set(type, key);
            rpc.notify("window.createTextEditorDecorationType", {
                key,
                options: serializeDecorationRenderOptions(options),
            });
            return type;
        },

        registerFileDecorationProvider: createFileDecorations(rpc, owner),

        // Getters, not copies: the list and the active terminal stay live.
        createTerminal: terminals.createTerminal.bind(terminals) as typeof vscode.window.createTerminal,
        get terminals(): readonly vscode.Terminal[] {
            return terminals.terminals;
        },
        get activeTerminal(): vscode.Terminal | undefined {
            return terminals.activeTerminal;
        },
        onDidOpenTerminal: terminals.onDidOpenTerminal,
        onDidCloseTerminal: terminals.onDidCloseTerminal,
        onDidChangeActiveTerminal: terminals.onDidChangeActiveTerminal,
        onDidChangeTerminalState: terminals.onDidChangeTerminalState,
        registerTerminalLinkProvider: terminals.registerLinkProvider.bind(terminals),
        registerTerminalProfileProvider: terminals.registerProfileProvider.bind(terminals),
        onDidChangeTerminalShellIntegration: terminals.onDidChangeTerminalShellIntegration,
        onDidStartTerminalShellExecution: terminals.onDidStartTerminalShellExecution,
        onDidEndTerminalShellExecution: terminals.onDidEndTerminalShellExecution,

        registerUriHandler: createUriHandlers(rpc, owner),

        // vscode-languageclient reports errors ONLY here, so the channel must be real.
        // id `extensions.<owner>.<slug>`: same-named channels of different extensions and host loggers do not collide.
        // A `{ log: true }` channel's id ends in `.log` (upstream `<extension>.<name>.log`): a plain channel of the same
        // name is another channel, its raw text and the log lines are kept apart.
        createOutputChannel: (name: string, languageIdOrOptions?: string | { log: true }): vscode.LogOutputChannel => {
            const prefix = owner.current === undefined ? "extensions." : `extensions.${owner.current}.`;
            const isLog = typeof languageIdOrOptions === "object";
            return createLogOutputChannel({
                rpc,
                id: prefix + slugifyChannelName(name) + (isLog ? ".log" : ""),
                name,
                isLog,
                // Stryker disable next-line ConditionalExpression: `true` gives a `{ log: true }` channel its options object as the language, which such a channel never sends, so the mutant is equivalent
                ...(typeof languageIdOrOptions === "string" ? { languageId: languageIdOrOptions } : {}),
                windowLogLevel,
            });
        },

        onDidChangeVisibleTextEditors: makeListenerEvent(visibleEditorsListeners),
        onDidChangeTextEditorViewColumn: makeListenerEvent(viewColumnListeners),

        // No notebook editors, as `workspace` has no notebook documents: Code Spell Checker subscribes at activation.
        activeNotebookEditor: undefined,
        visibleNotebookEditors: [],
        onDidChangeActiveNotebookEditor: noNotebookEditorEvent,
        onDidChangeVisibleNotebookEditors: noNotebookEditorEvent,
        onDidChangeNotebookEditorSelection: noNotebookEditorEvent,
        onDidChangeNotebookEditorVisibleRanges: noNotebookEditorEvent,

        // Tab object identity across snapshots is not guaranteed; extensions
        // compare by `input.uri` (deliberate deviation).
        tabGroups: {
            get all(): readonly vscode.TabGroup[] {
                return layout.groups.map(makeTabGroup);
            },
            get activeTabGroup(): vscode.TabGroup {
                const active = layout.groups.find((group) => group.isActive) ?? layout.groups.at(0);
                if (active === undefined) {
                    return {
                        isActive: true,
                        viewColumn: 1,
                        activeTab: undefined,
                        tabs: [],
                    };
                }
                return makeTabGroup(active);
            },
            onDidChangeTabs: makeListenerEvent(tabsListeners),
            onDidChangeTabGroups: makeListenerEvent(tabGroupsListeners),
            close: (
                tabOrTabs: vscode.Tab | readonly vscode.Tab[] | vscode.TabGroup | readonly vscode.TabGroup[],
                _preserveFocus?: boolean,
            ): Thenable<boolean> => {
                const items = Array.isArray(tabOrTabs) ? tabOrTabs : [tabOrTabs];
                if (items.length === 0) return Promise.resolve(true);
                if (tabAddress.has(items[0] as vscode.Tab)) {
                    const tabs = (items as vscode.Tab[]).flatMap((tab) => tabAddress.get(tab) ?? []);
                    return rpc.request("editor.closeTabs", { tabs });
                }
                const groupIds = (items as vscode.TabGroup[]).map((group) => {
                    // vscode.TabGroup.viewColumn is the ViewColumn enum, the same value as a number.
                    const column: number = group.viewColumn;
                    const snapshot = layout.groups.find((g) => g.viewColumn === column);
                    return snapshot?.groupId ?? -1;
                });
                return rpc.request("editor.closeGroups", { groupIds });
            },
        } satisfies vscode.TabGroups,

        showInputBox: (
            options?: vscode.InputBoxOptions,
            token?: vscode.CancellationToken,
        ): Thenable<string | undefined> => quickInput.showInputBox(options, token),
        // Cast to the four d.ts overloads: the implementation picks the result shape by `canPickMany`.
        showQuickPick: quickInput.showQuickPick as typeof vscode.window.showQuickPick,
        // Upstream `_workbench.pickWorkspaceFolder`: a single folder is still offered, no folder means no picker.
        showWorkspaceFolderPick: async (
            options?: vscode.WorkspaceFolderPickOptions,
        ): Promise<vscode.WorkspaceFolder | undefined> => {
            const folders = getWorkspaceFolders();
            if (folders === undefined || folders.length === 0) return undefined;
            const picks = folders.map((folder) => ({
                label: folder.name,
                description: nodePath.dirname(folder.uri.fsPath),
                folder,
            }));
            const pick = await quickInput.showQuickPick(picks, {
                placeHolder: options?.placeHolder ?? "Select workspace folder",
            });
            return (pick as (typeof picks)[number] | undefined)?.folder;
        },
        createQuickPick: <T extends vscode.QuickPickItem>(): vscode.QuickPick<T> => quickInput.createQuickPick<T>(),
        createInputBox: (): vscode.InputBox => quickInput.createInputBox(),
        showOpenDialog: async (options?: vscode.OpenDialogOptions): Promise<vscode.Uri[] | undefined> => {
            const result = parseWireOpenDialogResult(
                await rpc.request("window.showOpenDialog", {
                    defaultUri: options?.defaultUri?.toString(),
                    openLabel: options?.openLabel,
                    canSelectFiles: options?.canSelectFiles,
                    canSelectFolders: options?.canSelectFolders,
                    canSelectMany: options?.canSelectMany,
                    filters: toWireDialogFilters(options?.filters),
                    title: options?.title,
                }),
            );
            return result.uris?.map((uri) => Uri.parse(uri));
        },
        showSaveDialog: async (options?: vscode.SaveDialogOptions): Promise<vscode.Uri | undefined> => {
            const result = parseWireSaveDialogResult(
                await rpc.request("window.showSaveDialog", {
                    defaultUri: options?.defaultUri?.toString(),
                    saveLabel: options?.saveLabel,
                    filters: toWireDialogFilters(options?.filters),
                    title: options?.title,
                }),
            );
            return result.uri === null ? undefined : Uri.parse(result.uri);
        },

        // By the time this resolves, `editor.layoutChanged` is already applied: the host flushes it before replying.
        showTextDocument: (
            documentOrUri: vscode.TextDocument | vscode.Uri,
            columnOrOptions?: vscode.ViewColumn | vscode.TextDocumentShowOptions,
            preserveFocus?: boolean,
        ): Thenable<vscode.TextEditor> => {
            const uri = documentOrUri instanceof Uri ? documentOrUri : (documentOrUri as vscode.TextDocument).uri;
            const options: vscode.TextDocumentShowOptions =
                typeof columnOrOptions === "number"
                    ? { viewColumn: columnOrOptions, preserveFocus }
                    : (columnOrOptions ?? {});
            const selection = options.selection;
            const params = {
                uri: uri.toString(),
                ...(options.viewColumn !== undefined ? { viewColumn: options.viewColumn } : {}),
                ...(options.preserveFocus !== undefined ? { preserveFocus: options.preserveFocus } : {}),
                ...(selection !== undefined
                    ? {
                          selection: {
                              anchorLine: selection.start.line,
                              anchorCharacter: selection.start.character,
                              activeLine: selection.end.line,
                              activeCharacter: selection.end.character,
                          },
                      }
                    : {}),
            };
            const shown: Promise<IWireShowTextDocumentResult | null | undefined> = rpc.request(
                "editor.showTextDocument",
                params,
            );
            return shown.then((result) => {
                // Harnesses with a stub RPC answer undefined; `getEditorFor` memoizes by
                // (group, uri), so this is the same object as `activeTextEditor`.
                if (result === null || typeof result !== "object") {
                    return getEditorFor(registry.getOrCreate(uri), effectiveActiveGroupId());
                }
                return getEditorFor(registry.getOrCreate(Uri.parse(result.uri)), result.groupId);
            });
        },
        withProgress: progressApi.withProgress,
    };

    return implementsApi<typeof vscode.window>()(windowNs);
}

/**
 * Upstream `extHost.api.impl`: the public `showTextDocument` goes through `openTextDocument` for a uri, so a
 * missing file rejects and opens no tab. `vscode.open` keeps the plain show, as upstream. Disk only: other
 * schemes may be known to the host alone (`untitled:`, snapshots).
 */
export function openBeforeShow(
    show: typeof vscode.window.showTextDocument,
    openTextDocument: (uri: vscode.Uri) => Thenable<vscode.TextDocument>,
): typeof vscode.window.showTextDocument {
    const showAny = show as (...args: unknown[]) => Thenable<vscode.TextEditor>;
    return ((documentOrUri: unknown, ...rest: unknown[]) =>
        documentOrUri instanceof Uri && documentOrUri.scheme === "file"
            ? openTextDocument(documentOrUri).then(() => showAny(documentOrUri, ...rest))
            : showAny(documentOrUri, ...rest)) as typeof vscode.window.showTextDocument;
}

/** `undefined` for a string that is not a number (`"auto"` included: Diode does not re-detect on request). */
function normalizeTabSize(value: unknown): number | undefined {
    if (typeof value === "number") return Math.max(1, Math.floor(value));
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? undefined : Math.max(1, parsed);
}

function normalizeInsertSpaces(value: boolean | string): boolean {
    if (typeof value === "boolean") return value;
    if (value === "auto") return true;
    return value === "true";
}

/** `indentSize` is either a number or `"tabSize"` (same as tabSize, so skipped). */
function normalizeIndentSize(value: unknown): number | undefined {
    if (typeof value === "number") return Math.max(1, Math.floor(value));
    if (value === "tabSize") return undefined;
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? undefined : Math.max(1, parsed);
}

/** Upstream `MainThreadTextEditorProperties`: `editor.lineNumbers` as the API enum, anything unknown is `On`. */
function lineNumbersToApi(setting: unknown): vscode.TextEditorLineNumbersStyle {
    switch (setting) {
        case "off":
            return TextEditorLineNumbersStyle.Off;
        case "relative":
            return TextEditorLineNumbersStyle.Relative;
        case "interval":
            return TextEditorLineNumbersStyle.Interval;
        default:
            return TextEditorLineNumbersStyle.On;
    }
}

function toWireDialogFilters(filters: Readonly<Record<string, string[]>> | undefined): IWireDialogFilter[] | undefined {
    if (filters === undefined) return undefined;
    return Object.entries(filters).map(([name, extensions]) => ({ name, extensions }));
}

/** A deprecated fire-and-forget call: upstream's reply is `void`, so a host failure has no one to tell. */
const ignoreHostFailure = (): undefined => undefined;
