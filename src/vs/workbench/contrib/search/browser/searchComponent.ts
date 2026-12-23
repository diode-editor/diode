import { INHERITED_BG } from "@tuidom/core/dom/styles/tuiStyle";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { ButtonElement, type ButtonLabel } from "@tuidom/elements/button/buttonElement";
import { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { FillerElement } from "@tuidom/elements/layout/fillerElement";
import { HFlexElement, hflexFill, hflexFit, hflexFixed } from "@tuidom/elements/layout/hFlexElement";
import { PaddingContainerElement } from "@tuidom/elements/layout/paddingContainerElement";
import { VStackElement } from "@tuidom/elements/layout/vStackElement";
import { ListViewElement } from "@tuidom/elements/list/listViewElement";
import { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { LatestRequest } from "../../../../base/common/cancellation.ts";
import { listRowId } from "../../../../base/common/listRowId.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IRange } from "../../../../editor/common/core/iRange.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IStateService } from "../../../../platform/state/common/iStateService.ts";
import { StateServiceDIToken } from "../../../../platform/state/common/iStateService.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { Component } from "../../../browser/component.ts";
import { FIELD_ICON_WIDTH, FieldIconElement } from "../../../browser/parts/views/fieldIconElement.ts";
import { HeaderBodyViewElement } from "../../../browser/parts/views/headerBodyViewElement.ts";
import { UnderlineElement } from "../../../browser/parts/views/underlineElement.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import type { IViewWelcomeBlock } from "../../../browser/parts/views/viewWelcomeElement.ts";
import {
    excludeReaderFor,
    readUseIgnoreFiles,
    searchExcludeGlobs,
} from "../../../common/configuration/excludeSettings.ts";
import { SEARCH_QUERY_DETAILS_STATE, SEARCH_VIEW_MODE_STATE, type SearchViewMode } from "../../../common/stateKeys.ts";
import type { IJumpRecorder } from "../../../services/history/browser/historyService.ts";
import { JumpRecorderDIToken } from "../../../services/history/browser/historyService.ts";
import {
    type ISearchedFolder,
    relativePathInFolder,
    resolveSearchFolders,
} from "../../../services/search/common/searchFolders.ts";
import type {
    IFileMatch,
    IFolderTextQuery,
    ISearchHandle,
    ITextMatch,
    ITextSearchService,
} from "../../../services/search/common/textSearch.ts";
import { TextSearchServiceDIToken } from "../../../services/search/common/textSearch.ts";

import {
    buildFileRow,
    buildFolderRow,
    buildMatchRow,
    formatFileRow,
    formatMatchRow,
    type ISearchRowStyles,
} from "./searchResultRows.ts";
import { buildSearchTree, type SearchTreeNode } from "./searchResultTree.ts";

export const SearchComponentDIToken = token<SearchComponent>("SearchComponent");

export const SEARCH_VIEWLET_ID = "search";

export const SEARCH_VIEW_ID = "workbench.search.results";

// Not the upstream text ("Only open editors are currently searched"): we have no search over
// open editors, the query goes to ripgrep over the folders.
const SEARCH_WELCOME: readonly IViewWelcomeBlock[] = [
    { kind: "text", text: "Search needs an open folder." },
    { kind: "text", text: "" },
    { kind: "button", label: "Open Folder", command: "workbench.action.files.openFolder" },
];

export interface ISearchRevealEditor {
    goToPosition(line: number, column?: number): void;
    revealRange(range: IRange): void;
}

export interface ISearchRevealTarget {
    openUri(uri: Uri): void;
    getActiveEditor(): ISearchRevealEditor | null;
}

export const SearchRevealTargetDIToken = token<ISearchRevealTarget>("SearchRevealTarget");

const SEARCH_DEBOUNCE_MS = 150;
// ListViewElement can only append, and a new file may split a compact folder chain —
// the tree mode, and the list once it is grouped by folder, is rebuilt entirely, but at most once per interval.
const REBUILD_THROTTLE_MS = 100;

const CASE_GLYPH = "Aa";
const WORD_GLYPH = "ab";
const REGEX_GLYPH = ".*";

// The toggles are bare glyphs, not `[ Aa ]` buttons: dim until hovered, the active ones take the
// upstream `inputOption.active*` colors.
const TOGGLE_STYLE = {
    fg: "descriptionForeground",
    when: [
        { states: ["hover"], fg: "foreground" },
        { states: ["checked"], fg: "inputOption.activeForeground", bg: "inputOption.activeBackground" },
    ],
} as const;

interface IFileGroup {
    readonly absolutePath: string;
    readonly relPath: string;
    readonly matches: ITextMatch[];
}

interface IFolderResults {
    /** By absolute path, in the order they were found. */
    readonly files: Map<string, IFileGroup>;
    matchCount: number;
}

type SearchStatus = "idle" | "searching" | "done" | { readonly error: string };

type RowMeta =
    /** A workspace folder or a directory inside one. */
    | { readonly kind: "folder"; readonly element: TextLabelElement }
    | { readonly kind: "file"; readonly element: TextLabelElement; readonly group: IFileGroup }
    | {
          readonly kind: "match";
          readonly element: TextLabelElement;
          readonly group: IFileGroup;
          readonly match: ITextMatch;
      };

export class SearchComponent extends Component implements IContextKeyContributor {
    public static dependencies = [
        TextSearchServiceDIToken,
        IWorkspaceContextServiceDIToken,
        SearchRevealTargetDIToken,
        StateServiceDIToken,
        ContextKeyServiceDIToken,
        ViewsServiceDIToken,
        JumpRecorderDIToken,
        IConfigurationServiceDIToken,
        ProductIconServiceDIToken,
    ] as const;

    private readonly root: HeaderBodyViewElement;
    private readonly queryInput = new InputElement();
    private readonly includeInput = new InputElement();
    private readonly excludeInput = new InputElement();
    private readonly caseButton = new ButtonElement(CASE_GLYPH, { bare: true });
    private readonly wordButton = new ButtonElement(WORD_GLYPH, { bare: true });
    private readonly regexButton = new ButtonElement(REGEX_GLYPH, { bare: true });
    // The same chevron as the tree twisties: the line it sits on folds the include/exclude fields.
    private readonly detailsButton: ButtonElement;
    private readonly countLabel = new TextLabelElement("");
    private readonly headerStack = new VStackElement();
    private readonly queryRow: HFlexElement;
    private readonly detailsRow: HFlexElement;
    private readonly includeRow: HFlexElement;
    private readonly excludeRow: HFlexElement;
    private readonly includeUnderline = new UnderlineElement();
    private readonly excludeUnderline = new UnderlineElement();
    // Typeahead is off: typing letters in the search panel refines the query instead of jumping through results.
    public readonly results = new ListViewElement({ typeahead: false });
    private readonly scrollBars: ScrollBarDecorator;

    private caseSensitive = false;
    private wholeWord = false;
    private regex = false;

    private detailsExpanded: boolean;
    private viewMode: SearchViewMode;
    /** By `fsPath` of the workspace folder; only folders with matches. */
    private readonly folderResults = new Map<string, IFolderResults>();
    private rowMeta = new Map<string, RowMeta>();
    private status: SearchStatus = "idle";
    private searchedFolders: readonly string[] = [];
    private handle: ISearchHandle | null = null;
    private debounceTimer: ReturnType<typeof setTimeout> | null = null;
    private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
    private resultKeysTimer: ReturnType<typeof setTimeout> | null = null;
    private rowParents = new Map<string, string | null>();
    private firstRowId: string | null = null;
    private readonly latestSearch = new LatestRequest();

    public constructor(
        private readonly searchService: ITextSearchService,
        private readonly workspaceContext: IWorkspaceContextService,
        private readonly revealTarget: ISearchRevealTarget,
        private readonly stateService: IStateService,
        private readonly contextKeys: ContextKeyService,
        viewsService: ViewsService,
        private readonly jumps: IJumpRecorder,
        private readonly configurationService: IConfigurationService,
        private readonly icons: IProductIconService,
    ) {
        super();

        this.viewMode = this.stateService.get(SEARCH_VIEW_MODE_STATE);
        this.detailsExpanded = this.stateService.get(SEARCH_QUERY_DETAILS_STATE);
        this.detailsButton = new ButtonElement(this.detailsGlyph(), { bare: true });
        this.register(
            this.stateService.onDidOpenWorkspace(() => {
                this.restoreViewState();
            }),
        );
        this.register(
            this.workspaceContext.onDidChangeWorkspaceFolders(() => {
                this.onFoldersChanged();
            }),
        );
        // ContextMenuService doesn't call updateContextKeys — the key for `toggled` in "⋯" is set on change.
        this.contextKeys.set("searchViewMode", this.viewMode);

        this.queryInput.placeholder = "Search";
        this.includeInput.placeholder = "files to include";
        this.excludeInput.placeholder = "files to exclude";
        this.queryInput.onChange = () => {
            this.scheduleSearch();
        };
        this.includeInput.onChange = () => {
            this.scheduleSearch();
        };
        this.excludeInput.onChange = () => {
            this.scheduleSearch();
        };

        this.configureToggle(this.caseButton, () => {
            this.caseSensitive = !this.caseSensitive;
            this.onToggleChanged();
        });
        this.configureToggle(this.wordButton, () => {
            this.wholeWord = !this.wholeWord;
            this.onToggleChanged();
        });
        this.configureToggle(this.regexButton, () => {
            this.regex = !this.regex;
            this.onToggleChanged();
        });
        this.configureToggle(this.detailsButton, () => {
            this.toggleQueryDetails();
        });
        for (const input of [this.queryInput, this.includeInput, this.excludeInput]) {
            input.style = { ...input.style, bg: INHERITED_BG };
        }

        this.results.id = "searchResults";
        this.results.onActivate = (element) => {
            this.activateRow(listRowId(element));
        };
        this.results.onCollapsedChanged = () => {
            this.scheduleResultKeysUpdate();
        };
        this.refreshResultKeys();
        this.scrollBars = new ScrollBarDecorator(this.results);

        this.queryRow = this.buildQueryRow();
        this.detailsRow = this.buildDetailsRow();
        this.includeRow = this.buildIndentedRow(this.includeInput);
        this.excludeRow = this.buildIndentedRow(this.excludeInput);
        this.rebuildHeader();
        const paddedHeader = new PaddingContainerElement(this.headerStack, { left: 1, right: 1 });

        this.root = new HeaderBodyViewElement(paddedHeader, this.scrollBars);
        this.root.id = "searchView";
        this.root.style = { fg: "sideBar.foreground", bg: "sideBar.background" };
        this.countLabel.setColors("descriptionForeground", INHERITED_BG);

        viewsService.registerContainer({
            id: SEARCH_VIEWLET_ID,
            title: "SEARCH",
            // Stryker disable next-line StringLiteral: ViewsService only distinguishes "panel"; any other value (including a mutated one) goes to the sidebar, so replacing the string has no observable effect
            location: "sidebar",
            order: 1,
            visibleContextKey: "searchViewletVisible",
        });
        viewsService.registerView({
            canMoveView: true,
            id: SEARCH_VIEW_ID,
            containerId: SEARCH_VIEWLET_ID,
            title: "SEARCH",
            order: 10,
            body: this.root,
            // The query roots are the workspace folders (runSearch): without it the field would silently answer "No results".
            requiresWorkspaceFolder: true,
            placeholder: SEARCH_WELCOME,
            focus: () => {
                this.focus();
            },
        });

        this.register({
            dispose: () => {
                this.cancelSearch();
                if (this.resultKeysTimer !== null) {
                    clearTimeout(this.resultKeysTimer);
                    this.resultKeysTimer = null;
                }
            },
        });
    }

    public get view(): TUIElement {
        return this.root;
    }

    public focus(): void {
        this.queryInput.focus();
    }

    /** Like upstream CollapseDeepestExpandedLevel: matches visible → collapse only files, otherwise everything. */
    public collapseDeepestLevel(): void {
        const anyMatchVisible = [...this.rowMeta].some(([id, meta]) => meta.kind === "match" && this.isRowVisible(id));
        for (const [id, meta] of this.rowMeta) {
            if (meta.kind === "match") continue;
            if (anyMatchVisible && meta.kind !== "file") continue; // stage 1: files only
            this.results.setCollapsed(id, true);
        }
        this.refreshResultKeys();
    }

    public expandAll(): void {
        for (const id of this.results.getCollapsedIds()) {
            this.results.setCollapsed(id, false);
        }
        this.refreshResultKeys();
    }

    /** Upstream `selectNextMatch`: the match after the cursor in display order, wrapping; collapsed ancestors expand. */
    public focusNextResult(): void {
        this.stepMatch(1);
    }

    /** Upstream `selectPreviousMatch`: from a file row it is the last match of the file above. */
    public focusPreviousResult(): void {
        this.stepMatch(-1);
    }

    private stepMatch(delta: 1 | -1): void {
        // Only an empty list has no cursor, and then the loop below does not run.
        const cursorId = this.results.getCursorElement()?.id;
        // rowMeta keeps insertion order, which is the display order of the rows.
        const rows = [...this.rowMeta];
        const start = rows.findIndex(([id]) => id === cursorId);
        // The last step comes back to the cursor itself: a lone match is reopened, as upstream.
        for (let step = 1; step <= rows.length; step++) {
            const [id, meta] = rows[(((start + delta * step) % rows.length) + rows.length) % rows.length];
            if (meta.kind !== "match") continue;
            this.results.setCursorTo(id);
            this.activateRow(id);
            return;
        }
    }

    public focusNextInputBox(): void {
        if (this.queryInput.isFocused) {
            if (this.detailsExpanded) {
                this.includeInput.focus();
            } else {
                this.results.focus();
            }
            return;
        }
        if (this.includeInput.isFocused) {
            this.excludeInput.focus();
            return;
        }
        if (this.excludeInput.isFocused) {
            this.results.focus();
        }
    }

    public focusPreviousInputBox(): void {
        if (this.excludeInput.isFocused) {
            this.includeInput.focus();
            return;
        }
        if (this.includeInput.isFocused) {
            this.queryInput.focus();
        }
    }

    public focusSearchFromResults(): void {
        if (this.detailsExpanded) {
            this.excludeInput.focus();
        } else {
            this.queryInput.focus();
        }
    }

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("searchViewletFocus", this.containsFocus(active));
        contextKeys.set("searchInputBoxFocus", this.isInputBoxFocused(active));
        contextKeys.set("firstMatchFocus", this.isFirstResultFocused(active));
    }

    private isFirstResultFocused(active: TUIElement | null): boolean {
        if (active !== this.results || this.firstRowId === null) return false;
        return this.results.getCursorElement()?.id === this.firstRowId;
    }

    private containsFocus(active: TUIElement | null): boolean {
        for (let element = active; element !== null; element = element.getParent()) {
            if (element === this.root) return true;
        }
        return false;
    }

    private isInputBoxFocused(active: TUIElement | null): boolean {
        return active === this.queryInput || active === this.includeInput || active === this.excludeInput;
    }

    public getViewMode(): SearchViewMode {
        return this.viewMode;
    }

    public setViewMode(mode: SearchViewMode): void {
        if (mode === this.viewMode) return;
        this.viewMode = mode;
        this.contextKeys.set("searchViewMode", mode);
        this.stateService.store(SEARCH_VIEW_MODE_STATE, mode);
        this.rebuildRows();
    }

    /** Details expand with non-empty fields too: non-empty patterns are not hidden (VS Code parity). */
    public restoreViewState(): void {
        const mode = this.stateService.get(SEARCH_VIEW_MODE_STATE);
        if (mode !== this.viewMode) {
            this.viewMode = mode;
            this.contextKeys.set("searchViewMode", mode);
            this.rebuildRows();
        }
        const expanded =
            this.stateService.get(SEARCH_QUERY_DETAILS_STATE) ||
            this.includeInput.inputState.value !== "" ||
            this.excludeInput.inputState.value !== "";
        if (expanded !== this.detailsExpanded) {
            this.detailsExpanded = expanded;
            this.syncDetailsGlyph();
            this.rebuildHeader();
        }
    }

    public isQueryDetailsShown(): boolean {
        return this.detailsExpanded;
    }

    public toggleQueryDetails(show?: boolean, moveFocus = true): void {
        const next = show ?? !this.detailsExpanded;
        if (next !== this.detailsExpanded) {
            this.detailsExpanded = next;
            this.stateService.store(SEARCH_QUERY_DETAILS_STATE, next);
            this.syncDetailsGlyph();
            this.rebuildHeader();
        }
        if (!moveFocus) return;
        if (next) {
            this.includeInput.focus();
        } else {
            this.queryInput.focus();
        }
    }

    // The query underline carries the include/exclude chevron and separates the query from the rest of the block.
    private rebuildHeader(): void {
        const rows: TUIElement[] = [this.queryRow, this.detailsRow];
        if (this.detailsExpanded) {
            rows.push(this.includeRow, this.includeUnderline, this.excludeRow, this.excludeUnderline);
        }
        rows.push(this.countLabel);
        for (const row of rows) {
            row.layoutStyle = { width: "fill", height: 1 };
        }
        this.headerStack.replaceChildren(rows);
        this.headerStack.markDirty();
    }

    private buildDetailsRow(): HFlexElement {
        const row = new HFlexElement();
        row.addChild(new UnderlineElement(), { width: hflexFill(), height: 1 });
        row.addChild(this.detailsButton, { width: hflexFit(), height: 1 });
        return row;
    }

    private syncDetailsGlyph(): void {
        this.detailsButton.setLabel(this.detailsGlyph());
    }

    private detailsGlyph(): ButtonLabel {
        return { glyph: this.detailsExpanded ? "tree.expanded" : "tree.collapsed" };
    }

    /** include/exclude start under the query text, past the column of the search icon. */
    private buildIndentedRow(input: InputElement): HFlexElement {
        const row = new HFlexElement();
        row.addChild(new FillerElement(), { width: hflexFixed(FIELD_ICON_WIDTH), height: 1 });
        row.addChild(input, { width: hflexFill(), height: 1 });
        return row;
    }

    private buildQueryRow(): HFlexElement {
        const row = new HFlexElement();
        const prompt = this.register(new FieldIconElement(this.icons, "search"));
        row.addChild(prompt, { width: hflexFixed(FIELD_ICON_WIDTH), height: 1 });
        row.addChild(this.queryInput, { width: hflexFill(), height: 1 });
        row.addChild(this.caseButton, { width: hflexFit(), height: 1 });
        row.addChild(this.wordButton, { width: hflexFit(), height: 1 });
        row.addChild(this.regexButton, { width: hflexFit(), height: 1 });
        return row;
    }

    private configureToggle(button: ButtonElement, onActivate: () => void): void {
        button.focusable = false; // keep focus in the query input on click
        button.style = TOGGLE_STYLE;
        button.onActivate = onActivate;
    }

    private onToggleChanged(): void {
        this.caseButton.setChecked(this.caseSensitive);
        this.wordButton.setChecked(this.wholeWord);
        this.regexButton.setChecked(this.regex);
        this.runSearch();
    }

    private scheduleSearch(): void {
        if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = null;
            this.runSearch();
        }, SEARCH_DEBOUNCE_MS);
    }

    private runSearch(): void {
        this.cancelSearch();
        const ticket = this.latestSearch.start();
        this.folderResults.clear();
        this.clearRows();
        this.scheduleResultKeysUpdate();

        const folders = this.workspaceContext.getWorkspace().folders;
        if (folders.length === 0 || this.queryInput.inputState.value === "") {
            this.setStatus("idle");
            return;
        }
        const resolved = resolveSearchFolders(
            this.includeInput.inputState.value,
            this.excludeInput.inputState.value,
            folders,
        );
        if (resolved.kind === "unknownFolder") {
            this.setStatus({ error: `Workspace folder does not exist: ${resolved.name}` });
            return;
        }

        this.setStatus("searching");
        const queries = resolved.folders.map((searched) => this.buildQuery(searched));
        this.searchedFolders = queries.map((query) => query.folder);
        this.handle = this.searchService.search(queries, (match) => {
            if (!ticket.isStale()) this.onResult(match);
        });
        void this.handle.complete.then(() => {
            if (!ticket.isStale()) {
                this.flushRebuild();
                this.setStatus("done");
            }
        });
    }

    /** As upstream, the search is not repeated by itself: an added folder is seen by the next one. */
    private onFoldersChanged(): void {
        const current = new Set(this.workspaceContext.getWorkspace().folders.map((folder) => folder.uri.fsPath));
        for (const folder of this.folderResults.keys()) {
            if (!current.has(folder)) this.folderResults.delete(folder);
        }
        if (!this.searchedFolders.some((folder) => current.has(folder))) {
            // Nothing of the search is left, neither its results nor its answer "No results".
            this.latestSearch.start();
            this.handle?.cancel();
            this.status = "idle";
        }
        this.rebuildRows();
        this.updateCount();
        this.scheduleResultKeysUpdate();
    }

    private onResult(match: IFileMatch): void {
        const uri = Uri.file(match.absolutePath);
        const folder = this.workspaceContext.getWorkspaceFolder(uri);
        // The folder was removed while the search is running.
        if (folder === null) return;
        const folderKey = folder.uri.fsPath;
        let results = this.folderResults.get(folderKey);
        if (results === undefined) {
            results = { files: new Map(), matchCount: 0 };
            this.folderResults.set(folderKey, results);
        }
        let group = results.files.get(match.absolutePath);
        const isNewGroup = group === undefined;
        if (group === undefined) {
            const relPath = relativePathInFolder(folder, uri.path);
            group = { absolutePath: match.absolutePath, relPath, matches: [] };
            results.files.set(match.absolutePath, group);
        }
        for (const m of match.matches) group.matches.push(m);
        results.matchCount += match.matches.length;
        if (this.viewMode === "list" && !this.isGroupedByFolder()) {
            if (isNewGroup) this.appendFileRow(group, group.relPath);
            for (let i = group.matches.length - match.matches.length; i < group.matches.length; i++) {
                this.appendMatchRow(group, group.matches[i], i, fileRowId(group));
            }
            const fileMeta = this.rowMeta.get(fileRowId(group)) as Extract<RowMeta, { kind: "file" }>;
            formatFileRow(fileMeta.element, group.relPath, group.matches.length, this.rowStyles());
        } else {
            this.scheduleRebuild();
        }
        this.updateCount();
    }

    /** As upstream: matches of a single folder are shown without its row. */
    private isGroupedByFolder(): boolean {
        return this.folderResults.size > 1;
    }

    private matchCount(): number {
        let count = 0;
        for (const results of this.folderResults.values()) count += results.matchCount;
        return count;
    }

    private appendFileRow(group: IFileGroup, label: string, parentId?: string): void {
        const id = fileRowId(group);
        const element = buildFileRow(id, label, group.matches.length, this.rowStyles());
        this.registerRow(id, { kind: "file", element, group }, parentId);
        this.results.appendRow(element, { label, parentId });
    }

    private appendMatchRow(group: IFileGroup, match: ITextMatch, index: number, parentId: string): void {
        // The index within the group instead of a running counter: the id is stable across full
        // rebuilds — otherwise the cursor and collapsed state can't be restored.
        const id = `match:${group.absolutePath}:${String(index)}`;
        const element = buildMatchRow(id, match, this.rowStyles());
        this.registerRow(id, { kind: "match", element, group, match }, parentId);
        this.results.appendRow(element, { parentId });
    }

    private appendFolderRow(id: string, label: string, parentId?: string): void {
        const element = buildFolderRow(id, label);
        this.registerRow(id, { kind: "folder", element }, parentId);
        this.results.appendRow(element, { label, parentId });
    }

    private appendRootRow(id: string, name: string, matchCount: number): void {
        // Looks like a file row: the name and the number of matches under it.
        const element = buildFileRow(id, name, matchCount, this.rowStyles());
        this.registerRow(id, { kind: "folder", element }, undefined);
        this.results.appendRow(element, { label: name });
    }

    private registerRow(id: string, meta: RowMeta, parentId: string | undefined): void {
        this.rowMeta.set(id, meta);
        this.rowParents.set(id, parentId ?? null);
        this.firstRowId ??= id;
        this.scheduleResultKeysUpdate();
    }

    private isRowVisible(id: string): boolean {
        for (let parent = this.rowParents.get(id); parent != null; parent = this.rowParents.get(parent)) {
            if (this.results.isCollapsed(parent)) return false;
        }
        return true;
    }

    private appendFileWithMatches(group: IFileGroup, label: string, parentId: string | undefined): void {
        this.appendFileRow(group, label, parentId);
        group.matches.forEach((match, index) => {
            this.appendMatchRow(group, match, index, fileRowId(group));
        });
    }

    private appendTreeNodes(
        folder: string,
        nodes: readonly SearchTreeNode<IFileGroup>[],
        parentId: string | undefined,
    ): void {
        for (const node of nodes) {
            if (node.kind === "folder") {
                const id = `dir:${folder}/${node.path}`;
                this.appendFolderRow(id, node.label, parentId);
                this.appendTreeNodes(folder, node.children, id);
            } else {
                this.appendFileWithMatches(node.item, node.name, parentId);
            }
        }
    }

    // Debounced: the stream calls it per row, and a projection scan on each is O(n²).
    private scheduleResultKeysUpdate(): void {
        if (this.resultKeysTimer !== null) return;
        this.resultKeysTimer = setTimeout(() => {
            this.resultKeysTimer = null;
            this.refreshResultKeys();
        }, 100);
    }

    private refreshResultKeys(): void {
        this.contextKeys.set("hasSearchResult", this.folderResults.size > 0);
        this.contextKeys.set("viewHasSomeCollapsibleResult", this.results.hasVisibleExpandedRow());
    }

    private scheduleRebuild(): void {
        if (this.rebuildTimer !== null) return;
        this.rebuildTimer = setTimeout(() => {
            this.rebuildTimer = null;
            this.rebuildRows();
        }, REBUILD_THROTTLE_MS);
    }

    private flushRebuild(): void {
        if (this.rebuildTimer === null) return;
        clearTimeout(this.rebuildTimer);
        this.rebuildTimer = null;
        this.rebuildRows();
    }

    private clearRows(): void {
        this.results.clear();
        this.rowMeta.clear();
        this.rowParents.clear();
        this.firstRowId = null;
    }

    // Collapsed state and cursor survive a rebuild via stable ids; a collapsed compact chain
    // loses its collapsed state when split — its id dies with the chain.
    private rebuildRows(): void {
        const cursorId = this.results.getCursorElement()?.id ?? null;
        const collapsedIds = this.results.getCollapsedIds();
        this.clearRows();
        for (const { uri, name } of this.workspaceContext.getWorkspace().folders) {
            const folder = uri.fsPath;
            const results = this.folderResults.get(folder);
            if (results === undefined) continue;
            let rootId: string | undefined;
            if (this.isGroupedByFolder()) {
                rootId = `root:${folder}`;
                this.appendRootRow(rootId, name, results.matchCount);
            }
            if (this.viewMode === "list") {
                for (const group of results.files.values()) this.appendFileWithMatches(group, group.relPath, rootId);
            } else {
                this.appendTreeNodes(folder, buildSearchTree(results.files.values()), rootId);
            }
        }
        for (const id of collapsedIds) {
            if (this.rowMeta.has(id)) this.results.setCollapsed(id, true);
        }
        if (cursorId !== null && this.rowMeta.has(cursorId)) {
            this.results.setCursorTo(cursorId);
        }
    }

    private activateRow(rowId: string): void {
        const meta = this.rowMeta.get(rowId);
        /* v8 ignore start -- defensive: every appended row has meta under its id */
        if (meta === undefined) return;
        /* v8 ignore stop */
        if (meta.kind !== "match") {
            this.results.toggleCollapsed(rowId);
            return;
        }
        this.jumps.jump(() => {
            this.revealTarget.openUri(Uri.file(meta.group.absolutePath));
            const editor = this.revealTarget.getActiveEditor();
            /* v8 ignore start -- defensive: openUri always opens/activates an editor for the file */
            // Stryker disable next-line ConditionalExpression: the branch is unreachable for the same reason as for coverage
            if (editor === null) return;
            /* v8 ignore stop */
            // ripgrep's lineNumber is 1-based, the editor expects 0-based; columns are already 0-based.
            const line = meta.match.lineNumber - 1;
            editor.goToPosition(line, meta.match.startColumn);
            editor.revealRange(createRange(line, meta.match.startColumn, line, meta.match.endColumn));
        });
    }

    private buildQuery({ folder, includes, excludes }: ISearchedFolder): IFolderTextQuery {
        const settings = excludeReaderFor(this.configurationService, folder.uri);
        return {
            folder: folder.uri.fsPath,
            pattern: this.queryInput.inputState.value,
            isRegExp: this.regex,
            isCaseSensitive: this.caseSensitive,
            isWholeWord: this.wholeWord,
            includes,
            // Settings come before the typed patterns, not instead of them: the field refines the query on top, like upstream.
            // Setting patterns are root-relative (`common` is only `<root>/common`), typed ones match at any depth (`**/…`).
            excludes: [...searchExcludeGlobs(settings), ...excludes],
            useIgnoreFiles: readUseIgnoreFiles(settings),
        };
    }

    private setStatus(status: SearchStatus): void {
        this.status = status;
        this.updateCount();
    }

    private updateCount(): void {
        this.countLabel.setText(this.countText());
        this.countLabel.markDirty();
    }

    private countText(): string {
        if (typeof this.status === "object") return this.status.error;
        if (this.status === "idle") return "";
        const matchCount = this.matchCount();
        if (matchCount === 0) return this.status === "searching" ? "Searching…" : "No results";
        let fileCount = 0;
        for (const results of this.folderResults.values()) fileCount += results.files.size;
        return `${matchCount} results in ${fileCount} ${fileCount === 1 ? "file" : "files"}`;
    }

    private cancelSearch(): void {
        if (this.debounceTimer !== null) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }
        if (this.rebuildTimer !== null) {
            clearTimeout(this.rebuildTimer);
            this.rebuildTimer = null;
        }
        this.handle?.cancel();
        this.handle = null;
    }

    // Theme tokens are resolved by the cascade, so rows need no restyle on theme change.
    private rowStyles(): ISearchRowStyles {
        return {
            dimFg: "descriptionForeground",
            matchFg: "sideBar.foreground",
            matchBg: "editor.wordHighlightBackground",
        };
    }
}

/** Row ids carry absolute paths: equal files of two folders differ, and grouping by folder does not change them. */
function fileRowId(group: IFileGroup): string {
    return `file:${group.absolutePath}`;
}
