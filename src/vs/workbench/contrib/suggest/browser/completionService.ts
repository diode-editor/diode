import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { CompletionDetailsContent } from "@tuidom/elements/completionlist/completionDetailsElement";
import type { CompletionListItem } from "@tuidom/elements/completionlist/completionListElement";

import { assertReturnsDefined } from "../../../../base/common/assert.ts";
import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { LatestRequest } from "../../../../base/common/cancellation.ts";
import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Emitter, type Event } from "../../../../base/common/event.ts";
import {
    Disposable,
    DisposableStore,
    type IDisposable,
    MutableDisposable,
    toDisposable,
} from "../../../../base/common/lifecycle.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import { currentCursorChangeSource } from "../../../../editor/common/core/cursorChangeSource.ts";
import type { IPosition } from "../../../../editor/common/core/iPosition.ts";
import { comparePositions } from "../../../../editor/common/core/iPosition.ts";
import type { IRange } from "../../../../editor/common/core/iRange.ts";
import { createRange, rangesEqual } from "../../../../editor/common/core/iRange.ts";
import {
    createCursorSelection,
    type ISelection,
    isSelectionCollapsed,
    selectionToRange,
} from "../../../../editor/common/core/iSelection.ts";
import type { ITextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import { DEFAULT_WORD_REGEXP, getWordAtText } from "../../../../editor/common/core/wordHelper.ts";
import type {
    CompletionItemProvider,
    ICoreCompletionItem,
    ICoreResolvedCompletion,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import {
    CompletionItemInsertTextRule,
    CompletionItemTag,
    CompletionTriggerKind,
    isCompletionItemRanges,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import type { ISelectedSuggestionInfo } from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { type StandardTokenType, standardTokenTypeAt } from "../../../../editor/common/languages/standardTokenType.ts";
import type { ITextDocument } from "../../../../editor/common/model/iTextDocument.ts";
import { TrackedRangeStickiness } from "../../../../editor/common/model/trackedDecorations.ts";
import type { ILanguageFeaturesService } from "../../../../editor/common/services/languageFeatures.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { adjustTextWhitespace, snippetTextAt } from "../../../../editor/contrib/snippet/browser/snippetSession.ts";
import {
    type ISnippetVariableServices,
    type ISnippetVariableSources,
    leadingWhitespaceBefore,
    snippetVariablesNow,
    withSnippetVariables,
} from "../../../../editor/contrib/snippet/browser/snippetVariables.ts";
import {
    createCompletionMatcher,
    readSuggestFilterOptions,
} from "../../../../editor/contrib/suggest/browser/completionModel.ts";
import { ClipboardDIToken } from "../../../../platform/clipboard/common/iClipboard.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IStateService } from "../../../../platform/state/common/iStateService.ts";
import { StateServiceDIToken } from "../../../../platform/state/common/iStateService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { SUGGEST_DETAILS_VISIBLE_STATE } from "../../../common/stateKeys.ts";
import { bindActiveEditor } from "../../../services/editor/browser/activeEditorBinding.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { FocusTracker } from "../../../services/focus/browser/focusTracker.ts";
import { FocusTrackerDIToken } from "../../../services/focus/browser/focusTracker.ts";

import { collectWordCompletions } from "./collectWordCompletions.ts";
import { completionItemColor } from "./completionItemColor.ts";
import { provideCompletionGroups } from "./provideCompletions.ts";
import {
    type IQuickSuggestionsOptions,
    readQuickSuggestions,
    shouldAutoTrigger,
    valueFor,
} from "./quickSuggestions.ts";
import type { SuggestComponent } from "./suggestComponent.ts";
import { SuggestComponentDIToken } from "./suggestComponent.ts";

export const CompletionServiceDIToken = token<CompletionService>("CompletionService");

/** Where an accept range is while the companion edits move it. */
const ACCEPT_RANGE_DECORATION = {
    description: "suggest-accept-range",
    stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
};

function isSnippet(core: ICoreCompletionItem): boolean {
    return ((core.insertTextRules ?? 0) & CompletionItemInsertTextRule.InsertAsSnippet) !== 0;
}

function keepsWhitespace(core: ICoreCompletionItem): boolean {
    return ((core.insertTextRules ?? 0) & CompletionItemInsertTextRule.KeepWhitespace) !== 0;
}

/**
 * Letters of any script, like upstream `DEFAULT_WORD_REGEXP`: with ASCII `\w`, quick suggest flickered
 * on Cyrillic — it opened with an empty prefix and closed on the very next letter. Only for keeping a
 * pending request alive while the caret continues its run: `.` and `-` keep it across `os.` and `a-b`.
 */
const WORD_CHAR = /[\p{L}\p{M}\p{N}_.-]/u;

/** `CompletionItemKind.Text` — for word-based items. */
const KIND_TEXT = 0;

/** `vscode.CompletionItemKind.Snippet`. */
export const KIND_SNIPPET = 14;

/** How long to wait for resolve before inserting (auto-import edits). */
const ACCEPT_RESOLVE_TIMEOUT_MS = 300;

/** Like upstream `_waitForInlineCompletionsAndTrigger`. */
const INLINE_COMPLETIONS_WAIT_MS = 750;

/**
 * Upstream `product.defaultChatAgent.completionsEnablementSetting`: in `offWithInlineSuggestions`
 * mode it turns off buffer words.
 */
const COMPLETIONS_ENABLEMENT_SETTING = "github.copilot.enable";

/**
 * What upstream `SuggestModel` reads from `InlineCompletionsController`. The ghost text service itself
 * depends on {@link CompletionService}, so it is registered here rather than injected.
 */
export interface IInlineSuggestionsState {
    isVisible(): boolean;
    /** The request is debounced or in flight. */
    isLoading(): boolean;
    stopAutomatic(): void;
    readonly onDidChange: Event<void>;
}

/** What a retrigger keeps from the open popup. */
interface IReusedItems {
    readonly items: readonly ICoreCompletionItem[];
    readonly providerOf: Map<ICoreCompletionItem, CompletionItemProvider>;
}

export class CompletionService extends Disposable implements IContextKeyContributor {
    private readonly onDidCloseEmitter = this.register(new Emitter<ISelectedSuggestionInfo | undefined>());
    private readonly onDidChangeSelectedItemEmitter = this.register(new Emitter<void>());
    private selectedItemInfo: ISelectedSuggestionInfo | undefined;
    public static dependencies = [
        SuggestComponentDIToken,
        EditorServiceDIToken,
        CommandRegistryDIToken,
        StateServiceDIToken,
        FocusTrackerDIToken,
        LanguageFeaturesServiceDIToken,
        IConfigurationServiceDIToken,
        ClipboardDIToken,
        LanguageConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
    ] as const;

    private readonly component: SuggestComponent;
    private readonly group: IEditorService;
    private readonly commands: CommandRegistry;
    private readonly state: IStateService;
    private readonly languageFeatures: ILanguageFeaturesService;
    private readonly configuration: IConfigurationService;
    private readonly snippetVariables: ISnippetVariableServices;
    private inlineSuggestions: IInlineSuggestionsState | null = null;
    private readonly waitForInline = this.register(new MutableDisposable<DisposableStore>());
    private activeEditor: TextEditorPane | null = null;
    private prefixRange: IRange | null = null;
    // The line text before the prefix boundary: an edit there (`a ind` → `aind`) makes the prefix something
    // the user did not type (refilterOpen).
    // Stryker disable next-line StringLiteral: the value is not read before the first trigger() — refilterOpen runs only with the popup open, and trigger() opens it and sets the field
    private lineHead = "";
    // The popup was opened by something other than an explicit command (typing, trigger character).
    // Stryker disable next-line BooleanLiteral: the value is not read before the first trigger() — refilterOpen runs only with the popup open, and trigger() opens it and sets the field
    private autoSession = false;
    // The provider `range` is a snapshot of this same position: it tells how much was typed since the trigger.
    private triggerCaret: IPosition | null = null;
    // `null` means no requests yet; see cancelRequestIfCaretLeft.
    private requestCaret: IPosition | null = null;

    // Quick suggest, a trigger character request or a re-request of an incomplete list — which one
    // lives in pendingAutoSuggest (their delays differ).
    private readonly autoSuggest = this.register(
        new RunOnceScheduler(() => {
            assertReturnsDefined(this.pendingAutoSuggest)();
        }, 0),
    );
    // `null` until the first scheduleAuto; the scheduler fires only after it.
    private pendingAutoSuggest: (() => void) | null = null;
    private readonly latest = new LatestRequest();
    // The server filtered the list by the prefix — further typing must re-request, not narrow locally.
    private isIncomplete = false;
    private providerOf: ReadonlyMap<ICoreCompletionItem, CompletionItemProvider> = new Map();
    private snippetSuggestSupport: CompletionItemProvider | undefined;
    // Keyed by the item id at its source.
    private readonly resolvedItems = new Map<string, ICoreResolvedCompletion>();
    private readonly pendingResolves = new Map<string, Promise<ICoreResolvedCompletion | null>>();

    public constructor(
        component: SuggestComponent,
        group: IEditorService,
        commands: CommandRegistry,
        state: IStateService,
        focusTracker: FocusTracker,
        languageFeatures: ILanguageFeaturesService,
        configuration: IConfigurationService,
        clipboard: ISnippetVariableServices["clipboard"],
        languageConfigurations: ISnippetVariableServices["languageConfigurations"],
        workspace: ISnippetVariableServices["workspace"],
    ) {
        super();
        this.snippetVariables = { clipboard, languageConfigurations, workspace };
        this.configuration = configuration;
        this.component = component;
        this.group = group;
        this.commands = commands;
        this.state = state;
        this.languageFeatures = languageFeatures;
        this.component.view.onAccept = (item) => {
            this.accept(item);
        };
        this.component.view.onSelectionChanged = (item) => {
            this.showDetailsFor(item);
        };
        // After the list's own handler, which moves the selection to the hovered row.
        this.component.view.addEventListener("mousemove", () => {
            this.updateSelectedItem();
        });
        this.component.detailsVisible = this.state.get(SUGGEST_DETAILS_VISIBLE_STATE);
        // Keyboard focus loss (Ctrl+Tab, Quick Open): an in-flight response would raise the popup
        // under someone else's focus. Click focus is already covered by `close-on-outside`.
        this.register(
            focusTracker.onDidChangeFocus((active) => {
                if (!(active instanceof EditorElement)) this.close();
            }),
        );

        // The unconditional close() on editor change also cancels a pending auto suggest.
        this.register(
            bindActiveEditor(this.group, (editor, store) => {
                this.close();
                if (editor === null) return;
                store.add(
                    editor.onDidChangeCursorPosition(() => {
                        this.onCaretChanged(editor);
                    }),
                );
                store.add(
                    editor.onWillType((text) => {
                        this.onWillType(editor, text);
                    }),
                );
                store.add(
                    editor.onDidType((text) => {
                        this.onDidType(editor, text);
                    }),
                );
            }),
        );
    }

    /**
     * `auto` — quick suggest: like upstream, the popup is not shown if nothing matches the typed text,
     * and closes once further typing filters the list down to nothing.
     */
    public trigger(triggerCharacter?: string, auto = false): Promise<void> {
        return this.request(triggerCharacter, auto, false);
    }

    /**
     * Upstream `showSimpleSuggestions`: the popup with the items of `provider` alone, no buffer words, at the primary
     * caret even with a selection or several carets (a snippet choice and its mirrors): accept replaces the same text
     * around each caret.
     */
    public showSimpleSuggestions(provider: CompletionItemProvider): Promise<void> {
        return this.request(undefined, false, false, { onlyFrom: provider });
    }

    /**
     * Upstream `triggerSuggestAndAcceptBest` for tab completion: the item the popup would select is accepted without
     * showing the popup. `false` — nothing was inserted: no items, or the best one would leave the text as it is.
     */
    public async acceptBest(onlyFrom?: CompletionItemProvider): Promise<boolean> {
        let accepted = false;
        // Stryker disable next-line BooleanLiteral: `auto` is read only by the popup, and accepting the best item returns before it
        await this.request(undefined, false, false, {
            onlyFrom,
            onBest: (inserted) => {
                accepted = inserted;
            },
        });
        return accepted;
    }

    /**
     * Upstream `setSnippetSuggestSupport`: the snippets provider is asked alongside the registered ones, outside their
     * groups — its items neither stand in for the buffer words nor hide them.
     */
    public setSnippetSuggestSupport(provider: CompletionItemProvider): IDisposable {
        this.snippetSuggestSupport = provider;
        return toDisposable(() => {
            if (this.snippetSuggestSupport === provider) this.snippetSuggestSupport = undefined;
        });
    }

    /**
     * `retrigger` — the popup is open: keep the items of the providers not asked now, and the prefix boundary.
     * `onlyFrom` — {@link showSimpleSuggestions}; `onBest` — {@link acceptBest}: no popup, the best item is accepted
     * and `onBest` hears whether it was.
     */
    private async request(
        triggerCharacter: string | undefined,
        auto: boolean,
        retrigger: boolean,
        {
            onlyFrom,
            onBest,
        }: {
            readonly onlyFrom?: CompletionItemProvider;
            readonly onBest?: (accepted: boolean) => void;
        } = {},
    ): Promise<void> {
        this.cancelAutoSuggest();
        const editor = this.group.getActiveEditor();
        if (editor === null) return;

        // Multi-cursor and a selection are left to `showSimpleSuggestions`: the user's other carets may sit in other
        // words, which accept would overwrite.
        const selections = editor.viewState.selections;
        if (onlyFrom === undefined && (selections.length !== 1 || !isSelectionCollapsed(selections[0]))) return;

        const active = selections[0].active;

        // Upstream `providerFilter`: a trigger character asks only the providers that declare it — the snippets
        // provider declares none. Upstream `kindFilter`: hidden snippets are not even asked for.
        const snippetSuggestions = this.configuration.get("editor.snippetSuggestions", textResourceOverrides(editor));
        // Upstream `createSuggestFilter`: either setting hides the snippet kind.
        const showsSnippets =
            snippetSuggestions !== "none" &&
            this.configuration.get("editor.suggest.showSnippets", textResourceOverrides(editor));
        // `onlyFrom` asks that provider alone (upstream `CompletionOptions` with a provider filter).
        const snippets =
            onlyFrom === undefined && triggerCharacter === undefined && showsSnippets
                ? this.snippetSuggestSupport
                : undefined;
        const groups =
            onlyFrom !== undefined ? [[onlyFrom]] : this.languageFeatures.completionProvider.orderedGroups(editor);
        const plan = groups.map((group) => {
            const asked = group.filter(
                (provider) => triggerCharacter === undefined || provider.triggerCharacters.includes(triggerCharacter),
            );
            return { asked, notAsked: group.filter((provider) => !asked.includes(provider)) };
        });
        // A retrigger keeps the items of the providers it doesn't ask again; they count for their group.
        const kept: ReadonlySet<CompletionItemProvider> = retrigger ? new Set(this.providerOf.values()) : new Set();
        const ticket = this.latest.start();
        this.requestCaret = active;
        // No response deadline (like upstream): a language server on a cold start takes seconds, and an
        // open popup won't re-request. The ticket drops a stale response.
        const result = await provideCompletionGroups(
            plan.map(({ asked, notAsked }) => ({ asked, holdsItems: notAsked.some((provider) => kept.has(provider)) })),
            snippets !== undefined ? [snippets] : [],
            {
                uri: editor.uri.toString(),
                languageId: editor.languageId,
                versionId: editor.model.document.versionId,
                line: active.line,
                character: active.character,
                triggerKind:
                    triggerCharacter !== undefined
                        ? CompletionTriggerKind.TriggerCharacter
                        : CompletionTriggerKind.Invoke,
                // Stryker disable next-line ConditionalExpression: the request goes over RPC as JSON, which drops undefined fields — `{triggerCharacter: undefined}` is indistinguishable from absence for the provider
                ...(triggerCharacter !== undefined ? { triggerCharacter } : {}),
            },
            ticket.token,
        );
        if (ticket.isStale()) return;
        // The kept items of a group past the one that answered were never reached. A retrigger comes with its trigger
        // character, so the snippets are never asked again and keep theirs. `close()` cancels the ticket, so the items
        // looked at before the wait are still the popup's.
        const reused = retrigger
            ? this.reusableItems(
                  [
                      ...plan.slice(result.group, result.group + 1).flatMap((group) => group.notAsked),
                      this.snippetSuggestSupport,
                  ],
                  active,
              )
            : null;

        // The word may have grown while we waited: the list narrows to what is typed, not to the request snapshot.
        const caret = editor.viewState.selections[0].active;

        // The server filtered an incomplete list by the prefix at request time — it can't be narrowed locally
        // (gopls gives all items one `filterText`): re-request, like upstream `_onNewContext`.
        if (result.isIncomplete && caret.character > active.character) {
            void this.trigger(undefined, auto);
            return;
        }
        const caretLine = editor.viewState.document.getLineContent(caret.line);

        // Upstream `kindFilter`: hidden snippets go whoever sent them, a language server included.
        const extensionItems = showsSnippets ? result.items : result.items.filter((item) => item.kind !== KIND_SNIPPET);
        // The provider sets the prefix boundary with its `range`; without one it is the language's word up to
        // the cursor (upstream `getWordUntilPosition`): `os.pa` filters by `pa`. A retrigger keeps the original
        // boundary: upstream filters every item from its own `editStart`, our widget has one filter per list,
        // and the reused items were anchored there. The popup survived the wait (the ticket is fresh), so its
        // boundary is still set.
        const prefixStart =
            reused !== null
                ? assertReturnsDefined(this.prefixRange).start.character
                : (commonPrefixStart(extensionItems, active) ?? this.wordStart(editor, caretLine, caret.character));
        const prefix = caretLine.slice(prefixStart, caret.character);

        // Upstream's word provider is registered for `*`, in the last group of `orderedGroups`, and
        // `provideSuggestionItems` stops at the first group with results: words only when no provider has any.
        // It declares no trigger characters, so `providerFilter` leaves it out of a trigger character request.
        const items =
            reused !== null
                ? [...reused.items, ...extensionItems]
                : extensionItems.some((item) => result.providerOf.get(item) !== snippets) ||
                    triggerCharacter !== undefined ||
                    onlyFrom !== undefined
                  ? extensionItems
                  : [...extensionItems, ...this.wordItems(editor, prefix)];
        if (items.length === 0) {
            // A retrigger left nothing: the old list was all from the providers asked again.
            if (reused !== null) this.close();
            return;
        }

        // Only the popup needs the caret on screen: the best item is accepted with the caret scrolled away too.
        const anchor = editor.getCaretAnchor();
        if (anchor === null && onBest === undefined) return;

        this.activeEditor = editor;
        this.prefixRange = createRange(caret.line, prefixStart, caret.line, caret.character);
        this.lineHead = caretLine.slice(0, prefixStart);
        // Snapshot of the request cursor, not the current one: accept counts the characters typed since from it (resolveAcceptRange).
        this.triggerCaret = { line: active.line, character: active.character };
        this.isIncomplete = result.isIncomplete;
        if (reused === null) {
            this.providerOf = result.providerOf;
        } else {
            for (const [item, provider] of result.providerOf) reused.providerOf.set(item, provider);
            this.providerOf = reused.providerOf;
        }
        this.autoSession = auto;

        const view = this.component.view;
        // Read on every open: a settings change applies to the next popup without a restart.
        view.matcher = createCompletionMatcher(
            readSuggestFilterOptions(this.configuration, textResourceOverrides(editor)),
        );
        const snippetGroup = SNIPPET_SORT_GROUPS[snippetSuggestions] ?? 0;
        view.setItems(items.map((item) => toListItem(item, item.kind === KIND_SNIPPET ? snippetGroup : 0)));
        view.setFilter(prefix);
        if (onBest !== undefined) {
            onBest(this.acceptBestOf(editor));
            return;
        }
        if (view.items.length === 0) {
            // An auto request with no matches shows no popup (upstream: "nothing left" → cancel), otherwise any
            // word would open the whole list of buffer words.
            if (auto) {
                this.close();
                return;
            }
            view.setFilter("");
        }

        // The popup does not take focus — like VS Code.
        this.component.openAt(assertReturnsDefined(anchor));
        this.updateSelectedItem();
    }

    /** Upstream `makesTextEdit`: a plain item that is already typed out is not accepted. */
    private acceptBestOf(editor: TextEditorPane): boolean {
        // A failed accept leaves the request state behind: only `accept` reads it, after a new request sets it.
        const item = this.component.view.getSelectedItem();
        if (item === null) return false;
        const core = item.data as ICoreCompletionItem;
        const caret = editor.viewState.selections[0].active;
        // Stryker disable next-line BooleanLiteral: the insert and the replace range start at the same place
        const { start } = this.resolveAcceptRange(editor, core, assertReturnsDefined(this.prefixRange), false);
        const typed = editor.viewState.document.getTextInRange(
            createRange(start.line, start.character, caret.line, caret.character),
        );
        if (!isSnippet(core) && core.additionalEdits === undefined && typed === core.insertText) return false;
        this.accept(item);
        return true;
    }

    /** Upstream `getWordUntilPosition`: the start of the language's word at the cursor, or the cursor itself. */
    private wordStart(editor: TextEditorPane, line: string, character: number): number {
        return getWordAtText(character, this.wordPattern(editor), line)?.start ?? character;
    }

    private wordPattern(editor: TextEditorPane): RegExp {
        return this.snippetVariables.languageConfigurations.get(editor.languageId)?.wordPattern ?? DEFAULT_WORD_REGEXP;
    }

    private isAutoTriggerPosition(editor: TextEditorPane, { line, character }: IPosition): boolean {
        return shouldAutoTrigger(editor.viewState.document.getLineContent(line), character, this.wordPattern(editor));
    }

    public close(): void {
        this.closePopup(undefined);
    }

    private closePopup(accepted: ISelectedSuggestionInfo | undefined): void {
        // Fire only for an open popup: close() is called liberally (bindEditor — unconditionally).
        const wasOpen = this.isOpen();
        this.cancelAutoSuggest();
        this.component.close();
        this.activeEditor = null;
        this.prefixRange = null;
        this.triggerCaret = null;
        this.isIncomplete = false;
        this.selectedItemInfo = undefined;
        this.latest.cancel();
        if (wasOpen) {
            this.onDidCloseEmitter.fire(accepted);
        }
    }

    /** Doesn't fire if the popup was already closed. With the item about to be inserted, if one was accepted. */
    public readonly onDidClose = this.onDidCloseEmitter.event;

    /** Upstream `SuggestWidgetAdaptor.selectedItem`; `undefined` while the popup is closed. */
    public get selectedItem(): ISelectedSuggestionInfo | undefined {
        return this.selectedItemInfo;
    }

    /** Opening the popup selects an item; closing it is {@link onDidClose} alone. */
    public readonly onDidChangeSelectedItem = this.onDidChangeSelectedItemEmitter.event;

    /** Once the list, the prefix and the selection agree: the list reports its selection while it is being refilled. */
    private updateSelectedItem(): void {
        if (!this.isOpen()) return;
        const core = assertReturnsDefined(this.component.view.getSelectedItem()).data as ICoreCompletionItem;
        const editor = assertReturnsDefined(this.activeEditor);
        const range = this.resolveAcceptRange(editor, core, assertReturnsDefined(this.prefixRange), false);
        const next = suggestionInfo(editor, core, range);
        const last = this.selectedItemInfo;
        if (last?.text === next.text && rangesEqual(last.range, next.range)) return;
        this.selectedItemInfo = next;
        this.onDidChangeSelectedItemEmitter.fire();
    }

    public setInlineSuggestionsState(state: IInlineSuggestionsState): IDisposable {
        this.inlineSuggestions = state;
        return {
            dispose: () => {
                if (this.inlineSuggestions === state) this.inlineSuggestions = null;
            },
        };
    }

    public isOpen(): boolean {
        return this.component.isOpen();
    }

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("suggestWidgetVisible", this.isOpen());
        contextKeys.set("atEndOfWord", active instanceof EditorElement && this.isAtEndOfWord());
    }

    /**
     * Upstream `WordContextKey`: only with `editor.tabCompletion: on`, the start of a one-line selection ends a word.
     * Asked on every key while an editor has focus: the cheap checks go first.
     */
    private isAtEndOfWord(): boolean {
        const editor = this.group.getActiveEditor();
        if (editor === null) return false;
        if (this.configuration.get("editor.tabCompletion", textResourceOverrides(editor)) !== "on") {
            return false;
        }
        const range = selectionToRange(editor.viewState.selections[0]);
        const { line, character } = range.start;
        if (range.end.line !== line) return false;
        const word = getWordAtText(character, this.wordPattern(editor), editor.viewState.document.getLineContent(line));
        return word?.end === character;
    }

    public selectNext(): void {
        this.component.view.selectNext();
        this.updateSelectedItem();
    }

    public selectPrevious(): void {
        this.component.view.selectPrevious();
        this.updateSelectedItem();
    }

    public selectNextPage(): void {
        this.component.view.selectNextPage();
        this.updateSelectedItem();
    }

    public selectPreviousPage(): void {
        this.component.view.selectPreviousPage();
        this.updateSelectedItem();
    }

    /** `alternative` — upstream `acceptAlternativeSelectedSuggestion`: the other `editor.suggest.insertMode`. */
    public acceptSelected(alternative = false): void {
        const item = this.component.view.getSelectedItem();
        if (item !== null) this.accept(item, { alternative });
    }

    public hide(): void {
        this.close();
    }

    /** The choice survives a restart: it is the user's habit, not a property of the project. */
    public toggleDetails(): void {
        const next = !this.component.detailsVisible;
        this.component.detailsVisible = next;
        this.state.store(SUGGEST_DETAILS_VISIBLE_STATE, next);
        // Collapsing changes the popup width — the position must be recomputed.
        this.component.refreshDetailsLayout();
        // The selected item's description may not have been requested yet.
        if (next) this.showDetailsFor(this.component.view.getSelectedItem());
    }

    /**
     * Upstream `SuggestModel._onCursorChange`: only the keyboard filters the list; a caret moved by a command (an
     * extension: vim's Escape) or the mouse cancels the popup and the request. Deviation: an untagged change (undo,
     * find navigation, `cursorChangeSource.ts`) still filters, where upstream cancels on its `undo`/`api` sources too.
     */
    private onCaretChanged(editor: TextEditorPane): void {
        const source = currentCursorChangeSource();
        if (source === "command" || source === "mouse") {
            this.close();
            return;
        }
        if (!this.isOpen()) {
            this.cancelRequestIfCaretLeft(editor);
            return;
        }
        const selections = editor.viewState.selections;
        if (selections.length !== 1 || !isSelectionCollapsed(selections[0])) {
            this.close();
            return;
        }
        const active = selections[0].active;
        this.refilterOpen(editor, active, editor.viewState.document.getLineContent(active.line));
    }

    /**
     * The request matters while the cursor continues its word (upstream `_onNewContext`): there is no
     * response deadline, and a slow server's response would raise the popup where the user left long ago.
     */
    private cancelRequestIfCaretLeft(editor: TextEditorPane): void {
        const from = this.requestCaret;
        if (from === null) return;
        const selections = editor.viewState.selections;
        if (selections.length === 1 && isSelectionCollapsed(selections[0])) {
            const active = selections[0].active;
            const line = editor.viewState.document.getLineContent(active.line);
            if (
                active.line === from.line &&
                active.character >= from.character &&
                isWordRun(line.slice(from.character, active.character))
            ) {
                return;
            }
        }
        this.latest.cancel();
    }

    /**
     * Upstream `CommitCharacterController`: a commit character of the selected item accepts it before the character
     * is typed, so the character lands after the inserted text and is typed as usual (a trigger character opens a new
     * list).
     */
    private onWillType(editor: TextEditorPane, char: string): void {
        // A closed list keeps its last items; accept() does nothing then.
        const item = this.component.view.getSelectedItem();
        const core = item?.data as ICoreCompletionItem | undefined;
        if (core?.commitCharacters?.some((commit) => commit.startsWith(char)) !== true) return;
        if (!this.configuration.get("editor.acceptSuggestionOnCommitCharacter", textResourceOverrides(editor))) return;
        this.accept(assertReturnsDefined(item), { beforeTyping: true });
    }

    /**
     * A typing event, not "the line grew": accept, undo and paste don't count. Arrives AFTER the
     * cursor event of the same edit, so an open popup has already been filtered by the character.
     */
    private onDidType(editor: TextEditorPane, text: string): void {
        if (this.isTriggerCharacterCase(editor, text)) {
            if (!this.canShowSuggestWithInline(editor)) return;
            // The in-flight response is about the word before the character.
            this.latest.cancel();
            // Upstream `providerItemsToReuse`: only the providers declaring the character are asked, the others'
            // items stay — and stay on screen until the response (`retrigger`).
            const retrigger = this.isOpen();
            // On the next tick, outside the edit stack (upstream — immediately). Not `auto`: our prefix
            // also captures the character (`d.`), and without a provider range nothing would match it.
            this.scheduleAuto(() => void this.request(text, false, retrigger), 0);
        } else if (!this.isOpen()) {
            this.scheduleQuickSuggest(editor);
        }
    }

    /**
     * upstream `_triggerCharacterListener`: the character is declared by a provider of THIS document
     * (TypeScript's "." doesn't open the popup in markdown); a letter continuing a word goes the quick
     * suggest path.
     */
    private isTriggerCharacterCase(editor: TextEditorPane, text: string): boolean {
        const triggers = this.languageFeatures.completionProvider
            .ordered(editor)
            .flatMap((provider) => provider.triggerCharacters);
        if (!triggers.includes(text)) return false;
        if (!this.configuration.get("editor.suggestOnTriggerCharacters", textResourceOverrides(editor))) return false;
        const caret = editor.viewState.selections[0].active;
        return !this.isAutoTriggerPosition(editor, caret);
    }

    private refilterOpen(editor: TextEditorPane, active: IPosition, line: string): void {
        const prefixRange = this.prefixRange;
        // Unreachable: trigger() sets prefixRange together with opening, close() clears it.
        /* v8 ignore start -- defensive: see above */
        // Stryker disable next-line ConditionalExpression,BlockStatement: unreachable branch, see above
        if (prefixRange === null) {
            this.close();
            return;
        }
        /* v8 ignore stop */
        if (active.line !== prefixRange.start.line || active.character < prefixRange.start.character) {
            this.close();
            return;
        }
        // An edit left of the boundary (`a ind` → `aind`): the prefix is no longer what the user typed. Like
        // upstream `_onNewContext`, which cancels when the line start changes.
        const prefixStart = prefixRange.start.character;
        if (line.slice(0, prefixStart) !== this.lineHead) {
            this.close();
            return;
        }
        const anchor = editor.getCaretAnchor();
        if (anchor === null) {
            this.close();
            return;
        }
        // Like upstream `CompletionModel`: the list is filtered by everything typed since the boundary, word
        // characters or not (`require("@` keeps `@types/foo`), and closes only when nothing matched. An explicit
        // popup keeps the last non-empty list, unless the cursor is off a word: `cons{` + Enter gave `console`
        // (upstream `_onNewContext`: `leadingWord.word.length === 0` → cancel).
        const prefix = line.slice(prefixStart, active.character);
        const view = this.component.view;
        const keepLastNonEmpty =
            (!this.autoSession || this.isIncomplete) &&
            getWordAtText(active.character, this.wordPattern(editor), line) !== null;
        if (keepLastNonEmpty) {
            view.refineFilter(prefix);
        } else {
            view.setFilter(prefix);
            if (view.items.length === 0) {
                this.close();
                return;
            }
        }
        this.prefixRange = createRange(prefixRange.start.line, prefixStart, active.line, active.character);
        this.component.setAnchor(anchor);
        this.updateSelectedItem();

        // An incomplete list is filtered by the old prefix: show the narrowing right away, but re-request.
        if (this.isIncomplete) {
            const auto = this.autoSession;
            this.scheduleAuto(() => void this.trigger(undefined, auto), 0);
        }
    }

    private scheduleAuto(run: () => void, delayMs: number): void {
        // Stryker disable next-line CallExpression: the previous cycle's wait won't open the popup anyway — new typing changed the document version, which finish checks; we drop it right away so as not to hold a timer and a subscription
        this.waitForInline.clear();
        this.pendingAutoSuggest = run;
        this.autoSuggest.schedule(delayMs);
    }

    private cancelAutoSuggest(): void {
        this.autoSuggest.cancel();
        this.waitForInline.clear();
    }

    private quickSuggestions(editor: TextEditorPane): IQuickSuggestionsOptions {
        return readQuickSuggestions(this.configuration.get("editor.quickSuggestions", textResourceOverrides(editor)));
    }

    /** The gates are checked when the timer fires — against the state the user has typed up to by then. */
    private scheduleQuickSuggest(editor: TextEditorPane): void {
        const delay = this.configuration.get("editor.quickSuggestionsDelay", textResourceOverrides(editor));
        this.scheduleAuto(() => {
            this.doQuickSuggest(editor);
        }, delay);
    }

    /**
     * In `offWhenInlineCompletions` mode with a live inline provider, waits for ghost text first:
     * if it appears, the popup is not needed.
     */
    private doQuickSuggest(editor: TextEditorPane): void {
        // Scheduling happens only with the popup closed; a response in flight may have opened it since.
        if (this.isOpen()) return;
        // Guards against a silent editor change with no event (with an event, close cancels the schedule).
        if (this.group.getActiveEditor() !== editor) return;
        if (
            this.configuration.get("editor.suggest.snippetsPreventQuickSuggestions", textResourceOverrides(editor)) &&
            SnippetController2.get(editor).isInSnippet
        ) {
            return;
        }
        // A selection and multi-cursor are cut off by trigger() and by the wait's finish.
        const caret = editor.viewState.selections[0].active;
        if (!this.isAutoTriggerPosition(editor, caret)) return;

        // Upstream skips tokenization when everything is `on`/`off`; here the mode is always
        // looked up — the cursor is in the viewport, so rendering has already tokenized the line.
        const value = valueFor(this.quickSuggestions(editor), this.tokenTypeBefore(editor, caret));
        if (value === "off" || value === "inline") return;
        const waitForInline =
            value === "offWhenInlineCompletions" &&
            this.languageFeatures.inlineCompletionsProvider.has(editor) &&
            this.configuration.get("editor.inlineSuggest.enabled", textResourceOverrides(editor));
        if (!this.canShowSuggestWithInline(editor)) return;

        if (waitForInline) {
            this.waitForInlineAndTrigger(editor, caret);
        } else {
            void this.trigger(undefined, true);
        }
    }

    /**
     * The character left of the cursor, like upstream (`column - 2`). Tokenization is only topped up
     * cheaply (`tokenizeIfCheap`): a full pass up to the cursor in a large file costs seconds per keystroke.
     */
    private tokenTypeBefore(editor: TextEditorPane, caret: IPosition): StandardTokenType {
        const store = editor.viewState.tokenStore;
        store?.tokenizeIfCheap(caret.line);
        return standardTokenTypeAt(store?.getLineTokens(caret.line), Math.max(caret.character - 1, 0));
    }

    /** No ghost text — allowed; with ghost text, `editor.inlineSuggest.suppressSuggestions` decides. */
    private canShowSuggestWithInline(editor: TextEditorPane): boolean {
        if (this.inlineSuggestions?.isVisible() !== true) return true;
        return !this.configuration.get("editor.inlineSuggest.suppressSuggestions", textResourceOverrides(editor));
    }

    /**
     * upstream `_waitForInlineCompletionsAndTrigger`. No answer within {@link INLINE_COMPLETIONS_WAIT_MS} —
     * the popup opens and the ghost text request is abandoned; if the text or cursor moved, it's another cycle.
     */
    private waitForInlineAndTrigger(editor: TextEditorPane, caret: IPosition): void {
        const inline = this.inlineSuggestions;
        if (inline === null) {
            void this.trigger(undefined, true);
            return;
        }
        const versionId = editor.model.document.versionId;
        const store = new DisposableStore();
        this.waitForInline.value = store;
        // Ghost text already on screen — check() ends the wait at once, with no popup.
        const finish = (doTrigger: boolean): void => {
            this.waitForInline.clear();
            if (!doTrigger || this.isOpen()) return;
            const selections = editor.viewState.selections;
            if (
                this.group.getActiveEditor() === editor &&
                editor.model.document.versionId === versionId &&
                // Stryker disable next-line ConditionalExpression: trigger() cuts off multi-cursor itself; the guard avoids reading selections[0] of an empty list
                selections.length === 1 &&
                isSelectionCollapsed(selections[0]) &&
                selections[0].active.line === caret.line &&
                selections[0].active.character === caret.character
            ) {
                void this.trigger(undefined, true);
            }
        };
        const check = (): void => {
            if (inline.isVisible()) {
                finish(false);
            } else if (!inline.isLoading()) {
                finish(true);
            }
        };
        const timer = setTimeout(() => {
            finish(true);
            inline.stopAutomatic();
        }, INLINE_COMPLETIONS_WAIT_MS);
        store.add({
            dispose: () => {
                clearTimeout(timer);
            },
        });
        store.add(inline.onDidChange(check));
        check();
    }

    /** Which documents to take words from follows `editor.wordBasedSuggestions` (upstream `WordBasedCompletionItemProvider`). */
    private wordItems(editor: TextEditorPane, prefix: string): ICoreCompletionItem[] {
        const languageId = editor.languageId;
        const mode = this.configuration.get("editor.wordBasedSuggestions", textResourceOverrides(editor));
        if (mode === "off") return [];
        if (
            mode === "offWithInlineSuggestions" &&
            this.languageFeatures.inlineCompletionsProvider.has(editor) &&
            isCompletionsEnabled(this.configuration.get<unknown>(COMPLETIONS_ENABLEMENT_SETTING), languageId)
        ) {
            return [];
        }
        // Upstream computes word completions in the editor worker, which never sees a model above the sync limit;
        // a large file (docs/arch/Editor.md) contributes no words here either — its text may not fit a string.
        if (editor.isTooLargeForTokenization) return [];
        const others = this.group.getEditors().filter((candidate) => {
            // Stryker disable next-line ConditionalExpression,MethodExpression: equivalent — collectWordCompletions dedupes words, so the active document twice changes nothing
            return candidate !== editor && !candidate.isTooLargeForTokenization;
        });
        const sources =
            mode === "currentDocument"
                ? [editor]
                : [
                      editor,
                      ...others.filter((candidate) => mode === "allDocuments" || candidate.languageId === languageId),
                  ];
        const texts = sources.map((source) => source.getText());
        return collectWordCompletions(texts, prefix).map((word) => ({
            label: word,
            insertText: word,
            kind: KIND_TEXT,
        }));
    }

    /**
     * `core.range` is a snapshot at trigger time, while further typing is filtered locally: the range end
     * lags behind the cursor, and accept would leave a tail (`"editor.tabSize"di`).
     */
    private resolveAcceptRange(
        editor: TextEditorPane,
        core: ICoreCompletionItem,
        prefixRange: IRange,
        alternative: boolean,
    ): IRange {
        const range = core.range;
        if (range === undefined) return prefixRange;
        const caret = editor.viewState.selections[0].active;
        return followCaret(
            isCompletionItemRanges(range)
                ? this.replacesOnAccept(editor, alternative)
                    ? range.replace
                    : range.insert
                : range,
            assertReturnsDefined(this.triggerCaret),
            caret,
        );
    }

    /** Upstream `getOverwriteInfo`: the alternative accept flips the mode. */
    private replacesOnAccept(editor: TextEditorPane, alternative: boolean): boolean {
        const mode = this.configuration.get("editor.suggest.insertMode", textResourceOverrides(editor));
        return (mode === "replace") !== alternative;
    }

    /**
     * The items of `providers`, with their ranges moved to the new request cursor: after the
     * retrigger, accept counts the typed characters from it. Buffer words are not in `providerOf` and are not
     * kept: they never contain the non-word trigger character, so the filter has already hidden them.
     */
    private reusableItems(providers: readonly (CompletionItemProvider | undefined)[], caret: IPosition): IReusedItems {
        const from = assertReturnsDefined(this.triggerCaret);
        const items: ICoreCompletionItem[] = [];
        const providerOf = new Map<ICoreCompletionItem, CompletionItemProvider>();
        for (const [item, provider] of this.providerOf) {
            if (!providers.includes(provider)) continue;
            const move = (range: IRange): IRange => followCaret(range, from, caret);
            const range = item.range;
            const moved =
                range === undefined
                    ? item
                    : {
                          ...item,
                          range: isCompletionItemRanges(range)
                              ? { insert: move(range.insert), replace: move(range.replace) }
                              : move(range),
                      };
            items.push(moved);
            providerOf.set(moved, provider);
        }
        return { items, providerOf };
    }

    /**
     * `beforeTyping` — a commit character: the insertion can't wait for resolve, the character is typed right after.
     * `alternative` — the other `editor.suggest.insertMode`.
     */
    private accept(item: CompletionListItem, { beforeTyping = false, alternative = false } = {}): void {
        const editor = this.activeEditor;
        const core = item.data as ICoreCompletionItem | undefined;
        const prefixRange = this.prefixRange;
        if (editor === null || core === undefined || prefixRange === null) {
            this.close();
            return;
        }
        // Read the cursor BEFORE close() — resolveAcceptRange compares it with triggerCaret.
        const { document, selections } = editor.viewState;
        const range = this.resolveAcceptRange(editor, core, prefixRange, alternative);
        const ranges = rangesAroundCarets(document, selections, range);
        const carets = selections.map(selectionToRange);
        this.closePopup(suggestionInfo(editor, core, range));

        const id = core.id;
        const resolve = this.resolverOf(core);
        // Edits that came in the list itself (gopls) apply right away — upstream doesn't wait
        // for resolve in this case (`suggestController`, "sync additional edits").
        // A commit character is typed right after: nothing is waited for, `$CLIPBOARD` stays empty. Deviation: upstream
        // reads the clipboard with the list, when one of its snippets needs it.
        const insert = (additionalEdits: readonly ITextEdit[]): void => {
            if (isSnippet(core) && !beforeTyping) {
                withSnippetVariables(this.snippetVariables, editor.uri, editor.languageId, core.insertText, (read) => {
                    this.applyAccept(editor, ranges, carets, core, additionalEdits, read);
                });
            } else {
                this.applyAccept(editor, ranges, carets, core, additionalEdits);
            }
        };
        if (id === undefined || resolve === undefined || core.additionalEdits !== undefined) {
            insert(core.additionalEdits ?? []);
            return;
        }
        if (beforeTyping) {
            this.acceptBeforeTyping(editor, ranges, carets, core, id, resolve);
            return;
        }
        // The server returns auto-import edits only on resolve, and the details panel is usually hidden.
        // Wait briefly: insertion must not hang on a silent server.
        void this.resolveItem(id, resolve, ACCEPT_RESOLVE_TIMEOUT_MS).then((resolved) => {
            insert(resolved?.additionalEdits ?? []);
        });
    }

    /**
     * The insertion and its companion edits are one transaction (one Undo). A caret lands at the end of each
     * insertion, like upstream: `additionalTextEdits` only shift cursors.
     */
    private applyAccept(
        editor: TextEditorPane,
        ranges: readonly IRange[],
        carets: readonly IRange[],
        core: ICoreCompletionItem,
        additionalEdits: readonly ITextEdit[],
        variables?: ISnippetVariableSources,
    ): void {
        if (isSnippet(core)) {
            this.insertSnippet(
                editor,
                ranges,
                carets,
                core,
                additionalEdits,
                variables ?? snippetVariablesNow(this.snippetVariables, editor.uri, editor.languageId),
            );
        } else {
            this.insertText(editor, ranges, core, additionalEdits);
        }

        const command = core.command;
        // Stryker disable next-line ConditionalExpression: the runner fails on an unhandled error from a microtask, see #275
        if (command !== undefined) {
            // Run after the insertion, outside the current stack (editorconfig's
            // _triggerSuggestAfterDelay reopens the popup).
            queueMicrotask(() => {
                this.commands.execute(command.command, ...(command.arguments ?? []));
            });
        }
    }

    /**
     * Upstream inserts every item as a snippet, plain text escaped: `adjustWhitespace` unless the item keeps its
     * whitespace. Here plain text is one edit with its companions.
     */
    private insertText(
        editor: TextEditorPane,
        ranges: readonly IRange[],
        core: ICoreCompletionItem,
        additionalEdits: readonly ITextEdit[],
    ): void {
        const { viewState } = editor;
        const textAt = keepsWhitespace(core)
            ? (): string => core.insertText
            : (range: IRange): string =>
                  adjustTextWhitespace(
                      core.insertText,
                      leadingWhitespaceBefore(viewState.document, range.start),
                      viewState,
                  );
        // The edit below synchronously calls onCaretChanged — don't let it auto-reopen the popup.
        editor.applyExternalEdits(
            [...ranges.map((range) => createTextEdit(range, textAt(range))), ...additionalEdits],
            "Accept Completion",
            (inverse) =>
                inverse
                    .slice(0, ranges.length)
                    .map(({ range: { end } }) => createCursorSelection(end.line, end.character)),
        );
    }

    /**
     * Upstream `_insertSuggestion` for a snippet item: the companion edits first, then the snippet at every caret,
     * one undo step. The ranges and the carets' selections, which the selection variables read, are tracked through
     * the companion edits (an import above moves them).
     */
    private insertSnippet(
        editor: TextEditorPane,
        ranges: readonly IRange[],
        carets: readonly IRange[],
        core: ICoreCompletionItem,
        additionalEdits: readonly ITextEdit[],
        variables: ISnippetVariableSources,
    ): void {
        const document = editor.model.document;
        let tracked = [...ranges, ...carets];
        const withCompanions = additionalEdits.length > 0;
        // Stryker disable next-line ConditionalExpression: equivalent — with no companion edits the tracked ranges come back as they went in
        if (withCompanions) {
            const ids = document.deltaDecorations(
                // Stryker disable next-line ArrayDeclaration: deltaDecorations ignores an id it does not hold
                [],
                tracked.map((range) => ({ range, options: ACCEPT_RANGE_DECORATION })),
            );
            editor.applyExternalEdits(additionalEdits, "Accept Completion", undefined, { undoStopAfter: false });
            tracked = ids.map((id) => assertReturnsDefined(document.getDecorationRange(id)));
            document.deltaDecorations(ids, []);
        }
        SnippetController2.get(editor).insert(
            ranges.map((_, i) => ({
                range: tracked[i],
                template: core.insertText,
                selection: tracked[ranges.length + i],
            })),
            {
                keepWhitespace: keepsWhitespace(core),
                undoStopBefore: !withCompanions,
                variables,
            },
        );
    }

    /**
     * Upstream's "async additional edits": the item goes in now with the edits resolve already brought, or else the
     * edits follow when it answers, as their own undo step — unless the document changed before one of them meanwhile.
     */
    private acceptBeforeTyping(
        editor: TextEditorPane,
        ranges: readonly IRange[],
        carets: readonly IRange[],
        core: ICoreCompletionItem,
        id: string,
        resolve: (id: string) => Promise<ICoreResolvedCompletion | null>,
    ): void {
        const cached = this.resolvedItems.get(id);
        this.applyAccept(editor, ranges, carets, core, cached?.additionalEdits ?? []);
        if (cached !== undefined) return;
        // The ends of the changes since the insertion; a reload from disk invalidates every position.
        // Stryker disable next-line ArrayDeclaration: equivalent — a non-position element compares as NaN and never counts as a change
        const changeEnds: IPosition[] = [];
        let flushed = false;
        const listener = editor.model.document.onDidChangeModelContent((event) => {
            flushed ||= event.isFlush;
            for (const { range } of event.changes) changeEnds.push(range.end);
        });
        void this.resolveItem(id, resolve)
            .then((resolved) => {
                // Stryker disable next-line CallExpression: only a leak — the listener just collects positions nobody reads anymore
                listener.dispose();
                const edits = resolved?.additionalEdits;
                if (edits === undefined || flushed) return;
                const moved = edits.some(({ range }) =>
                    changeEnds.some((end) => comparePositions(end, range.start) < 0),
                );
                if (!moved) editor.applyExternalEdits(edits, "Accept Completion");
            })
            .catch(onUnexpectedError);
    }

    /** No request while the panel is hidden: for a language server it is a request per list movement. */
    private showDetailsFor(item: CompletionListItem | null): void {
        if (!this.component.detailsVisible) return;
        const core = item?.data as ICoreCompletionItem | undefined;
        if (core === undefined) {
            this.component.setDetailsContent(null);
            return;
        }
        this.component.setDetailsContent(detailsContent(core, this.resolvedItems.get(core.id ?? "")));

        const id = core.id;
        if (id === undefined) return;
        const resolve = this.resolverOf(core);
        // Stryker disable next-line ConditionalExpression: without the check `resolve(id)` throws from an unawaited promise — the runner crashes on an unhandled error instead of a test failing (see docs/MUTATION.md#раннер-упал-на-мутанте--тоже-не-проверено-и-это-почти-всегда-наш-код); the "provider without resolve" branch is covered by the test of a source without a resolver
        if (resolve === undefined) return;
        // Caching and merging of parallel requests live inside resolveItem; don't
        // duplicate the check here, or its branch becomes dead.
        void this.resolveItem(id, resolve).then((resolved) => {
            if (resolved === null) return;
            // The user may have moved to another item while the description was fetched.
            const selected = this.component.view.getSelectedItem()?.data as ICoreCompletionItem | undefined;
            if (selected?.id !== id) return;
            this.component.setDetailsContent(detailsContent(core, resolved));
        });
    }

    /** `undefined` — the provider can't resolve. */
    private resolverOf(
        core: ICoreCompletionItem,
    ): ((id: string) => Promise<ICoreResolvedCompletion | null>) | undefined {
        const provider = this.providerOf.get(core);
        return provider?.resolveCompletionItem?.bind(provider);
    }

    /** The result is cached; parallel requests for one id merge into one RPC. */
    private async resolveItem(
        id: string,
        resolve: (id: string) => Promise<ICoreResolvedCompletion | null>,
        timeoutMs?: number,
    ): Promise<ICoreResolvedCompletion | null> {
        const cached = this.resolvedItems.get(id);
        if (cached !== undefined) return cached;

        let pending = this.pendingResolves.get(id);
        if (pending === undefined) {
            // Stryker disable next-line ArrowFunction: `undefined` instead of `null` is indistinguishable downstream — it doesn't enter the cache (get returns the same undefined), and consumers read the result via `?.`
            pending = resolve(id).catch(() => null);
            this.pendingResolves.set(id, pending);
            void pending.then((resolved) => {
                this.pendingResolves.delete(id);
                if (resolved !== null) this.resolvedItems.set(id, resolved);
            });
        }
        if (timeoutMs === undefined) return pending;
        // Race with a timeout only on the accept path: a buffer edit waits behind it,
        // and "the server is thinking" must not read as a hang.
        return Promise.race([
            pending,
            new Promise<null>((resolve) => {
                setTimeout(() => {
                    resolve(null);
                }, timeoutMs);
            }),
        ]);
    }
}

/** upstream `isCompletionsEnabledFromObject`: the language key beats `"*"`; not an object — disabled. */
function isCompletionsEnabled(setting: unknown, languageId: string): boolean {
    if (typeof setting !== "object" || setting === null || Array.isArray(setting)) return false;
    const byLanguage = setting as Readonly<Record<string, unknown>>;
    if (byLanguage[languageId] !== undefined) return Boolean(byLanguage[languageId]);
    return Boolean(byLanguage["*"]);
}

/** An empty run is a "word" too. */
function isWordRun(text: string): boolean {
    for (const char of text) {
        if (!WORD_CHAR.test(char)) return false;
    }
    return true;
}

/**
 * Moves the end of a `range` snapshotted at `from` by the characters typed up to `to` — only for a range ending
 * on the cursor line.
 */
function followCaret(range: IRange, from: IPosition, to: IPosition): IRange {
    if (range.end.line !== from.line) return range;
    return createRange(
        range.start.line,
        range.start.character,
        range.end.line,
        range.end.character + to.character - from.character,
    );
}

/**
 * Upstream `SnippetSession.createEditsAndSnippetsFromSelections` for an item accepted with several carets (only
 * `showSimpleSuggestions` opens the popup with them): what the item replaces around the primary caret is replaced
 * around every other one, and where the text there differs, that caret's selection is.
 */
function rangesAroundCarets(
    document: Pick<ITextDocument, "getTextInRange">,
    selections: readonly ISelection[],
    range: IRange,
): IRange[] {
    const [{ active: caret }, ...others] = selections;
    if (others.length === 0) return [range];
    const before = caret.character - range.start.character;
    const after = range.end.character - caret.character;
    const text = document.getTextInRange(range);
    return [
        range,
        ...others.map((selection) => {
            const { line, character } = selection.active;
            const around = createRange(line, character - before, line, character + after);
            return document.getTextInRange(around) === text ? around : selectionToRange(selection);
        }),
    ];
}

/** Upstream `SuggestItemInfo.fromSuggestion`. */
function suggestionInfo(
    { viewState }: TextEditorPane,
    core: ICoreCompletionItem,
    range: IRange,
): ISelectedSuggestionInfo {
    const text = isSnippet(core)
        ? snippetTextAt(viewState.document, range.start, core.insertText, viewState)
        : core.insertText;
    return { range, text };
}

/** The items' common `range.start.character`; `null` — no ranges, or they differ. */
function commonPrefixStart(items: readonly ICoreCompletionItem[], caret: IPosition): number | null {
    let start: number | null = null;
    for (const item of items) {
        if (item.range === undefined) continue;
        const range = isCompletionItemRanges(item.range) ? item.range.insert : item.range;
        if (range.start.line !== caret.line || range.start.character > caret.character) return null;
        if (start === null) {
            start = range.start.character;
        } else if (start !== range.start.character) {
            return null;
        }
    }
    return start;
}

/** `labelDetail` is preferred over `detail`: in LSP it is a compact signature, while `detail` can be a paragraph. */
function detailsContent(core: ICoreCompletionItem, resolved?: ICoreResolvedCompletion): CompletionDetailsContent {
    const detail = resolved?.detail ?? core.detail ?? core.labelDetail;
    const documentation = resolved?.documentation ?? core.documentation;
    return {
        ...(detail !== undefined && detail !== "" ? { detail } : {}),
        ...(documentation !== undefined && documentation !== "" ? { documentation } : {}),
    };
}

/** Upstream `snippetUpComparator`/`snippetDownComparator`: the kind is compared before the match score. */
const SNIPPET_SORT_GROUPS: Readonly<Partial<Record<string, number>>> = { top: -1, bottom: 1 };

function toListItem(core: ICoreCompletionItem, sortGroup: number): CompletionListItem {
    let color: { readonly value: number | undefined } | undefined;
    return {
        sortGroup,
        label: core.label,
        ...(core.detail !== undefined ? { detail: core.detail } : {}),
        ...(core.labelDetail !== undefined ? { labelDetail: core.labelDetail } : {}),
        ...(core.kind !== undefined ? { kind: core.kind } : {}),
        ...(core.filterText !== undefined ? { filterText: core.filterText } : {}),
        ...(core.sortText !== undefined ? { sortText: core.sortText } : {}),
        ...(core.tags?.includes(CompletionItemTag.Deprecated) === true ? { deprecated: true } : {}),
        ...(core.preselect === true ? { preselect: true } : {}),
        data: core,
        // Parsed when its row is drawn, and once, as upstream parses in `renderElement`: Tailwind answers with
        // thousands of color items, and parsing them all costs tens of milliseconds per answer.
        get color() {
            color ??= { value: completionItemColor(core) };
            return color.value;
        },
    };
}
