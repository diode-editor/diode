import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { LatestRequest } from "../../../../base/common/cancellation.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable } from "../../../../base/common/lifecycle.ts";
import { commonPrefixLength } from "../../../../base/common/strings.ts";
import type { IPosition } from "../../../../editor/common/core/iPosition.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection, isSelectionCollapsed } from "../../../../editor/common/core/iSelection.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type {
    ICoreInlineCompletionItem,
    IInlineCompletionCommand,
    ISelectedSuggestionInfo,
} from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { InlineCompletionTriggerKind } from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import type { ILanguageFeaturesService } from "../../../../editor/common/services/languageFeatures.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { SnippetParser, Text } from "../../../../editor/contrib/snippet/browser/snippetParser.ts";
import {
    type ISnippetVariableServices,
    withSnippetVariables,
} from "../../../../editor/contrib/snippet/browser/snippetVariables.ts";
import { ClipboardDIToken } from "../../../../platform/clipboard/common/iClipboard.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { bindActiveEditor } from "../../../services/editor/browser/activeEditorBinding.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { CompletionService } from "../../suggest/browser/completionService.ts";
import { CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { type IInlineCompletionsAnswer, provideInlineCompletions } from "./provideInlineCompletions.ts";

export const InlineCompletionsServiceDIToken = token<InlineCompletionsService>("InlineCompletionsService");

/**
 * Ghost text is the tail of `insertText` past what is typed: matching typing shrinks the suggestion
 * locally, Backspace grows it back, a mismatch dismisses it.
 */
interface IInlineSession {
    readonly editor: TextEditorPane;
    readonly line: number;
    /** Start of the replaced range: the provider's `range.start` or the request cursor. */
    readonly startCharacter: number;
    /** The text the ghost shows and the typing matches; of a snippet, the text of its template. */
    readonly insertText: string;
    /** Upstream `snippetInfo`: accept inserts this template as a snippet. */
    readonly snippet?: string;
    /**
     * Length of the line right of the replaced range when the suggestion came. Edits touch the range, not the text
     * after it, so the range ends this far from the end of the line (upstream `withEdit` grows the range likewise).
     */
    readonly tailLength: number;
    /** The provider was asked about the item selected in the suggest popup. */
    readonly forSelectedItem: boolean;
    readonly command: IInlineCompletionCommand | undefined;
    /** The answer the item came with: whoever drops the session disposes it. */
    readonly answer: IInlineCompletionsAnswer;
}

/**
 * Settings are read on EVERY access, not cached: an edit to `settings.json` applies without a
 * restart.
 */
export class InlineCompletionsService extends Disposable implements IContextKeyContributor {
    public static dependencies = [
        EditorServiceDIToken,
        CompletionServiceDIToken,
        IConfigurationServiceDIToken,
        LanguageFeaturesServiceDIToken,
        ClipboardDIToken,
        LanguageConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
    ] as const;

    private readonly group: IEditorService;
    private readonly completionService: CompletionService;
    private readonly configuration: IConfigurationService;
    private readonly languageFeatures: ILanguageFeaturesService;
    private readonly snippetVariables: ISnippetVariableServices;

    private session: IInlineSession | null = null;
    // A "shown / awaiting answer" change — quick suggest waits for it (offWhenInlineCompletions).
    private readonly onDidChangeStateEmitter = this.register(new Emitter<void>());
    // Stryker disable next-line BooleanLiteral: the initializer value is never read — show() overwrites the field before a session exists, hide() resets it to true
    private indentationLessThanTabSize = true;

    private readonly autoTrigger = this.register(
        new RunOnceScheduler(() => {
            void this.trigger(InlineCompletionTriggerKind.Automatic);
        }, 0),
    );
    // Cancelling the ticket also stops the provider's work via the token: a suggestion may be backed
    // by a paid LLM call.
    private readonly latest = new LatestRequest();
    // The accept edit must not re-request a suggestion by itself.
    private suppressAutoTriggerOnce = false;

    public constructor(
        group: IEditorService,
        completionService: CompletionService,
        configuration: IConfigurationService,
        languageFeatures: ILanguageFeaturesService,
        clipboard: ISnippetVariableServices["clipboard"],
        languageConfigurations: ISnippetVariableServices["languageConfigurations"],
        workspace: ISnippetVariableServices["workspace"],
    ) {
        super();
        this.snippetVariables = { clipboard, languageConfigurations, workspace };
        this.group = group;
        this.completionService = completionService;
        this.configuration = configuration;
        this.languageFeatures = languageFeatures;

        this.register(
            bindActiveEditor(this.group, (editor, store) => {
                this.hide();
                if (editor === null) return;
                // "Content was edited" marker: set by the content listener, consumed by the
                // cursor handler (the view state is consistent there).
                let contentDidChange = false;
                store.add(
                    editor.onDidChangeContent(() => {
                        contentDidChange = true;
                    }),
                );
                store.add(
                    editor.onDidChangeCursorPosition(() => {
                        const wasEdit = contentDidChange;
                        contentDidChange = false;
                        this.onCaretChanged(wasEdit);
                    }),
                );
                // An accepted suggest item may be a snippet: its session hides the suggestion that continues the item.
                store.add(
                    SnippetController2.get(editor).onDidUpdateState(() => {
                        if (this.suppressedInSnippetMode(editor)) this.hide();
                    }),
                );
            }),
        );
        // Under the suggest popup only the ghost text that continues the selected item is drawn, but the session lives
        // on; the providers are asked about each newly selected item.
        this.register(
            this.completionService.onDidChangeSelectedItem(() => {
                this.showAgain();
                this.replaceRequest();
                this.onDidChangeStateEmitter.fire();
            }),
        );
        this.register(
            this.completionService.onDidClose((accepted) => {
                this.onPopupClosed(accepted);
            }),
        );
        this.register(
            this.completionService.setInlineSuggestionsState({
                isVisible: () => this.isOpen(),
                isLoading: () => this.autoTrigger.isScheduled() || this.latest.pending,
                stopAutomatic: () => {
                    this.hide();
                },
                onDidChange: this.onDidChangeStateEmitter.event,
            }),
        );
        this.register({
            dispose: () => {
                this.hide();
            },
        });
    }

    /** The ghost text is on screen: an open suggest popup hides a suggestion that does not continue its item. */
    public isOpen(): boolean {
        return this.session !== null && this.isShown(this.session);
    }

    /**
     * Upstream `state`: with an item selected in the suggest popup, only a suggestion that augments it. One that does
     * not start with the typed text (`csl`, `CON` for `console`) cannot be drawn until the item is accepted.
     */
    private isShown(session: IInlineSession): boolean {
        const { viewState } = session.editor;
        const typed = viewState.document
            .getLineContent(session.line)
            .slice(session.startCharacter, viewState.selections[0].active.character);
        return session.insertText.startsWith(typed) && this.continuesSelectedItem(session);
    }

    /** Also true without the popup. */
    private continuesSelectedItem(session: IInlineSession): boolean {
        const selected = this.completionService.selectedItem;
        return selected === undefined || augments(session, selected);
    }

    /**
     * An accepted item is typed text to the suggestion that continues it: the suggestion stays, and nothing is asked
     * (deviation: upstream asks again, as after any edit). A dismissed popup gives the suggestion back; one that
     * answered about the selected item is shown until the answer without it, as upstream.
     */
    private onPopupClosed(accepted: ISelectedSuggestionInfo | undefined): void {
        const { session } = this;
        if (accepted !== undefined && session !== null && augments(session, accepted)) {
            this.latest.cancel();
            this.cancelAutoTrigger();
            this.show(session);
            return;
        }
        if (accepted !== undefined) this.clearSession();
        if (!this.showAgain()) {
            this.replaceRequest();
            return;
        }
        this.latest.cancel();
        this.cancelAutoTrigger();
        if (session?.forSelectedItem === true) this.scheduleAutoTrigger();
    }

    /** `false`: there is no suggestion, or it no longer fits the text and is dropped. */
    private showAgain(): boolean {
        const { session } = this;
        if (session === null || this.validCaretForSession(session, this.group.getActiveEditor()) === null) {
            this.clearSession();
            return false;
        }
        this.show(session);
        return true;
    }

    /**
     * Via the scheduler, not a direct trigger, so the gates are re-checked. In the manual mode an explicit request in
     * flight goes on: nothing would replace it.
     */
    private replaceRequest(): void {
        if (!this.autoTriggerEnabled(this.group.getActiveEditor())) return;
        this.latest.cancel();
        this.scheduleAutoTrigger();
    }

    public updateContextKeys(contextKeys: ContextKeyService): void {
        contextKeys.set("inlineSuggestionVisible", this.isOpen());
        contextKeys.set("inlineSuggestionRequestPending", this.isRequestPending());
        contextKeys.set("inlineSuggestionHasIndentationLessThanTabSize", this.hasIndentationLessThanTabSize());
    }

    /**
     * Needed by Escape: while there is no ghost text `inlineSuggestionVisible` is false, yet `.hide`
     * must cancel an unfinished request.
     */
    private isRequestPending(): boolean {
        return this.latest.pending;
    }

    private hasIndentationLessThanTabSize(): boolean {
        // The field resets to true together with the session (hide): "session === null, field false" is unreachable.
        // Stryker disable next-line ConditionalExpression,LogicalOperator: see above
        return this.session === null || this.indentationLessThanTabSize;
    }

    /**
     * Shown in the MIDDLE of a line too: the render splices in phantom columns, the rest of the line
     * shifts right. Under an open suggest popup an answer that does not continue the selected item waits invisibly.
     * `enabled: false` only stops the auto request — an explicit `Invoke` goes through.
     */
    public async trigger(triggerKind: InlineCompletionTriggerKind = InlineCompletionTriggerKind.Invoke): Promise<void> {
        try {
            await this.request(triggerKind);
        } finally {
            // Any outcome ends the wait for quick suggest.
            this.onDidChangeStateEmitter.fire();
        }
    }

    private async request(triggerKind: InlineCompletionTriggerKind): Promise<void> {
        this.cancelAutoTrigger();
        const editor = this.group.getActiveEditor();
        if (editor === null) return;
        const providers = this.languageFeatures.inlineCompletionsProvider.ordered(editor);
        if (providers.length === 0) return;
        if (editor.readOnly) return;
        if (this.suppressedInSnippetMode(editor)) return;
        if (triggerKind === InlineCompletionTriggerKind.Automatic && !this.autoTriggerEnabled(editor)) return;

        const selections = editor.viewState.selections;
        if (selections.length !== 1 || !isSelectionCollapsed(selections[0])) return;
        const caret = selections[0].active;
        const lineContent = editor.viewState.document.getLineContent(caret.line);

        const versionId = editor.viewState.document.versionId;
        const selectedSuggestionInfo = this.completionService.selectedItem;
        const ticket = this.latest.start();
        const answer = await provideInlineCompletions(
            providers,
            {
                uri: editor.uri.toString(),
                languageId: editor.languageId,
                versionId,
                line: caret.line,
                character: caret.character,
                triggerKind,
                selectedSuggestionInfo,
                timeoutMs: this.requestTimeoutMs(editor),
            },
            ticket.token,
        );
        ticket.done();
        // Escape, an editor change, a caret move and any edit (each one reports the caret) cancel the ticket, whether or
        // not the provider listened.
        if (ticket.isStale() || this.group.getActiveEditor() !== editor) {
            answer.dispose();
            return;
        }

        const forSelectedItem = selectedSuggestionInfo !== undefined;
        const sessions = answer.items
            .map((item) => this.sessionFromItem(editor, item, caret, lineContent, answer, forSelectedItem))
            .filter((session) => session !== null);
        const session = sessions.find((candidate) => this.continuesSelectedItem(candidate)) ?? sessions.at(0);
        if (session !== undefined) {
            this.session?.answer.dispose();
            this.show(session);
            return;
        }
        answer.dispose();
        // Leave the pending auto request alone (a closing popup may have scheduled it): a full hide() would
        // eat someone else's scheduled request.
        this.clearSession();
    }

    private autoTriggerEnabled(editor: TextEditorPane | null): boolean {
        return this.configuration.get("editor.inlineSuggest.enabled", textResourceOverrides(editor));
    }

    /**
     * Upstream `suppressInSnippetMode` hides the suggestion state as a whole: no request, of either kind.
     */
    private suppressedInSnippetMode(editor: TextEditorPane): boolean {
        return (
            this.configuration.get("editor.inlineSuggest.suppressInSnippetMode", textResourceOverrides(editor)) &&
            SnippetController2.get(editor).isInSnippet
        );
    }

    /** Ms. */
    private autoTriggerDelayMs(editor: TextEditorPane | null): number {
        return this.configuration.get("editor.inlineSuggest.delay", textResourceOverrides(editor));
    }

    /** Ms. */
    private requestTimeoutMs(editor: TextEditorPane): number {
        return this.configuration.get("editor.inlineSuggest.requestTimeout", textResourceOverrides(editor));
    }

    public acceptCurrent(): void {
        const session = this.session;
        // A suggestion hidden under the popup is not accepted: the user cannot see it.
        if (session === null || !this.isShown(session)) return;
        const editor = this.group.getActiveEditor();
        const caret = this.validCaretForSession(session, editor);
        /* v8 ignore start -- defensive: onCaretChanged kills the session before a
           mismatch can survive until the command (the dispatcher updates keys before resolving) */
        // Stryker disable ConditionalExpression,LogicalOperator,BlockStatement,CallExpression: unreachable defensive guard, see v8 ignore
        if (editor === null || caret === null) {
            this.hide();
            return;
        }
        // Stryker restore ConditionalExpression,LogicalOperator,BlockStatement,CallExpression
        /* v8 ignore stop */
        this.takeSession();
        this.hide();
        // Upstream runs the command after the edit, of either kind; the answer is held until then. A microtask later:
        // extensions get the new selection at the end of the tick, and the command is to see it.
        const finish = (): void => {
            queueMicrotask(() => {
                session.command?.run();
                session.answer.dispose();
            });
        };
        const range = createRange(session.line, session.startCharacter, session.line, caret.character);
        const { snippet } = session;
        if (snippet === undefined) {
            // The edit below synchronously fires onCaretChanged — keep it from re-requesting.
            this.suppressAutoTriggerOnce = true;
            editor.applyExternalEdits(
                [createTextEdit(range, session.insertText)],
                "Accept Inline Suggestion",
                ([inserted]) => [createCursorSelection(inserted.range.end.line, inserted.range.end.character)],
            );
            finish();
            return;
        }
        // Upstream `accept` with `snippetInfo`: the range replaced by the snippet at its start, one undo step.
        withSnippetVariables(this.snippetVariables, editor.uri, editor.languageId, snippet, (variables) => {
            this.suppressAutoTriggerOnce = true;
            SnippetController2.get(editor).insert([{ range, template: snippet }], { variables });
            finish();
        });
    }

    /**
     * Escape means "don't", not "hide": otherwise a request in flight or a pending one would pop up as
     * ghost text a second later.
     */
    public hide(): void {
        this.latest.cancel();
        this.cancelAutoTrigger();
        this.clearSession();
        this.onDidChangeStateEmitter.fire();
    }

    /** Leaves requests alone, unlike {@link hide}. */
    private clearSession(): void {
        this.takeSession()?.answer.dispose();
    }

    /** The answer of the returned session is the caller's to dispose. */
    private takeSession(): IInlineSession | null {
        const { session } = this;
        if (session === null) return null;
        session.editor.setGhostText(null);
        this.session = null;
        // Stryker disable next-line BooleanLiteral: paired with the session === null guard in hasIndentationLessThanTabSize — a mismatch is unreachable
        this.indentationLessThanTabSize = true;
        return session;
    }

    /**
     * `null` means the item fails the show gate: the typed text is a prefix of `filterText ?? insertText`,
     * the tail is non-empty (vscode.d.ts contract), the range is single-line on the cursor line. Under the suggest
     * popup a suggestion that continues the selected item passes whatever is typed: accepting the item replaces that.
     */
    private sessionFromItem(
        editor: TextEditorPane,
        item: ICoreInlineCompletionItem,
        caret: IPosition,
        lineContent: string,
        answer: IInlineCompletionsAnswer,
        forSelectedItem: boolean,
    ): IInlineSession | null {
        let startCharacter = caret.character;
        if (item.range !== undefined) {
            const range = item.range;
            if (range.start.line !== caret.line || range.end.line !== caret.line) return null;
            if (range.start.character > caret.character || range.end.character < caret.character) return null;
            startCharacter = range.start.character;
        }
        const text = textOf(item);
        const { insertText } = text;
        const typed = lineContent.slice(startCharacter, caret.character);
        if (insertText === typed) return null;
        const session: IInlineSession = {
            editor,
            line: caret.line,
            startCharacter,
            ...text,
            tailLength: lineContent.length - (item.range?.end.character ?? caret.character),
            forSelectedItem,
            command: item.command,
            answer,
        };
        if (forSelectedItem && this.continuesSelectedItem(session)) return session;
        if (!(item.filterText ?? insertText).startsWith(typed)) return null;
        if (!insertText.startsWith(typed)) return null;
        return session;
    }

    /** `null` means the session is broken. The rest of the line RIGHT of the cursor does not count: it shifts right past the ghost. */
    private validCaretForSession(session: IInlineSession, editor: TextEditorPane | null): IPosition | null {
        if (editor !== session.editor) return null;
        const selections = editor.viewState.selections;
        if (selections.length !== 1 || !isSelectionCollapsed(selections[0])) return null;
        const caret = selections[0].active;
        if (caret.line !== session.line || caret.character < session.startCharacter) return null;
        const lineContent = editor.viewState.document.getLineContent(caret.line);
        const typed = lineContent.slice(session.startCharacter, caret.character);
        if (!session.insertText.startsWith(typed)) return null;
        const remainder = session.insertText.slice(typed.length);
        if (remainder === "") return null;
        // Upstream `inlineCompletionIsVisible`: an edit put the suggestion's text into its range right of the caret (the
        // XML extension inserts the closing tag there while its inline completion offers the same tag; an accepted
        // snippet item leaves the caret inside its text). The ghost would draw that text twice.
        const rightOfCaret = lineContent.slice(caret.character, lineContent.length - session.tailLength);
        if (rightOfCaret !== "" && remainder.startsWith(rightOfCaret)) return null;
        return caret;
    }

    /** Under an open suggest popup a session that does not continue its item is remembered but not drawn. */
    private show(session: IInlineSession): void {
        const caretCharacter = session.editor.viewState.selections[0].active.character;
        const remainder = session.insertText.slice(caretCharacter - session.startCharacter);
        const lines = remainder.split("\n");
        this.session = session;
        this.indentationLessThanTabSize = computeIndentationLessThanTabSize(
            session.editor.viewState.document.getLineContent(session.line),
            caretCharacter,
            lines[0],
            session.editor.viewState.tabSize,
        );
        session.editor.setGhostText(
            this.isShown(session) ? { line: session.line, character: caretCharacter, lines } : null,
        );
    }

    /** An edit without a session schedules an auto request — as upstream, on any text change. */
    private onCaretChanged(wasEdit: boolean): void {
        const suppressed = this.suppressAutoTriggerOnce;
        this.suppressAutoTriggerOnce = false;
        // The request snapshot is stale: the guards drop the answer anyway, so the provider may stop work now.
        this.latest.cancel();

        const editor = this.group.getActiveEditor();
        if (editor === null) {
            this.hide();
            return;
        }

        const session = this.session;
        if (session !== null) {
            const caret = this.validCaretForSession(session, editor);
            // Re-show only on an EDIT: a cursor move dismisses the suggestion (arrows remove the ghost text, as upstream).
            if (caret !== null && wasEdit) {
                this.show(session);
                return;
            }
            this.hide();
        }

        const selections = editor.viewState.selections;
        // The gate is repeated in trigger() before the RPC — a "widening" mutant only
        // schedules a request that cuts itself off; not observable.
        // Stryker disable next-line LogicalOperator,ConditionalExpression,EqualityOperator: see above
        const single = selections.length === 1 && isSelectionCollapsed(selections[0]);

        // A caret moved under the suggest popup changes the range of its item: the providers are asked again.
        const asks = wasEdit || this.completionService.selectedItem !== undefined;
        if (!suppressed && asks && single) {
            this.scheduleAutoTrigger();
        } else {
            this.cancelAutoTrigger();
        }
    }

    private scheduleAutoTrigger(): void {
        this.autoTrigger.schedule(this.autoTriggerDelayMs(this.group.getActiveEditor()));
    }

    private cancelAutoTrigger(): void {
        this.autoTrigger.cancel();
    }
}

/**
 * Upstream `singleTextEditAugments` of both edits without the text they share with the document: the suggestion
 * replaces at least the item's range, and its text starts with the item's.
 */
function augments(session: IInlineSession, item: ISelectedSuggestionInfo): boolean {
    const lineContent = session.editor.viewState.document.getLineContent(session.line);
    const { start, end } = item.range;
    const sessionEnd = lineContent.length - session.tailLength;
    const typedOfItem = commonPrefixLength(lineContent.slice(start.character, end.character), item.text);
    const typedOfSession = commonPrefixLength(
        lineContent.slice(session.startCharacter, end.character),
        session.insertText,
    );
    return (
        end.character <= sessionEnd &&
        start.character + typedOfItem === session.startCharacter + typedOfSession &&
        session.insertText.startsWith(item.text.slice(typedOfItem), typedOfSession)
    );
}

/**
 * Upstream `provideInlineCompletions` → `snippetInfo`: a template of plain text is that text, otherwise the ghost shows
 * the template's text and accept inserts the template.
 */
function textOf(item: ICoreInlineCompletionItem): Pick<IInlineSession, "insertText" | "snippet"> {
    if (item.isSnippet !== true) return { insertText: item.insertText };
    const parsed = new SnippetParser().parse(item.insertText);
    const [first] = parsed.children;
    if (parsed.children.length === 1 && first instanceof Text) return { insertText: first.value };
    return { insertText: parsed.toString(), snippet: item.insertText };
}

/** An "indented" suggestion with the cursor in the indentation must not steal Tab from indenting (upstream `getIndentationInfo`). */
export function computeIndentationLessThanTabSize(
    lineContent: string,
    caretCharacter: number,
    ghostFirstLine: string,
    tabSize: number,
): boolean {
    const beforeCaret = lineContent.slice(0, caretCharacter);
    const cursorInIndentation = beforeCaret.trim().length === 0;
    if (!cursorInIndentation) return true;

    let width = 0;
    for (const char of ghostFirstLine) {
        // A tab always pads the width up to a tabSize multiple, i.e. to
        // >= tabSize (width here is always < tabSize — otherwise we would have exited earlier).
        if (char === "\t") return false;
        if (char !== " ") break;
        width += 1;
        if (width >= tabSize) return false;
    }
    return true;
}
