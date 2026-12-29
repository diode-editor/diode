import { CancellationTokenNone, type ICancellationToken } from "../../../../../base/common/cancellation.ts";
import { Emitter } from "../../../../../base/common/event.ts";
import { Disposable, DisposableStore, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import type { IRange } from "../../../../../editor/common/core/iRange.ts";
import type { ITextEdit } from "../../../../../editor/common/core/iTextEdit.ts";
import type {
    ICallHierarchyIncomingCall,
    ICallHierarchyOutgoingCall,
    ICallHierarchyRequest,
    ICallHierarchySession,
} from "../../../../../editor/common/languages/iCallHierarchySource.ts";
import type {
    IApplyCodeActionOptions,
    ICodeActionRequest,
    ICoreCodeAction,
} from "../../../../../editor/common/languages/iCodeActionSource.ts";
import type { ICodeLensRequest } from "../../../../../editor/common/languages/iCodeLensSource.ts";
import type { IColorInformation, IDocumentColorRequest } from "../../../../../editor/common/languages/iColorSource.ts";
import type {
    ICompletionRequest,
    ICoreCompletionResult,
    ICoreResolvedCompletion,
} from "../../../../../editor/common/languages/iCompletionSource.ts";
import type {
    ICoreDefinitionLocation,
    IDefinitionRequest,
} from "../../../../../editor/common/languages/iDefinitionSource.ts";
import type {
    IDocumentHighlight,
    IDocumentHighlightRequest,
} from "../../../../../editor/common/languages/iDocumentHighlightSource.ts";
import type {
    DataTransferEntries,
    IDocumentPasteEditsRequest,
    IDocumentPasteRequest,
} from "../../../../../editor/common/languages/iDocumentPasteEditSource.ts";
import type {
    ICoreDocumentSymbol,
    IDocumentSymbolRequest,
} from "../../../../../editor/common/languages/iDocumentSymbolSource.ts";
import type {
    IEvaluatableExpression,
    IEvaluatableExpressionRequest,
} from "../../../../../editor/common/languages/iEvaluatableExpressionSource.ts";
import type { IFoldingRequest } from "../../../../../editor/common/languages/iFoldingSource.ts";
import type {
    IFormattingRequest,
    IOnTypeFormattingRequest,
} from "../../../../../editor/common/languages/iFormattingSource.ts";
import type { ICoreHover, IHoverRequest } from "../../../../../editor/common/languages/iHoverSource.ts";
import type { IInlayHintsRequest, InlayHintDetails } from "../../../../../editor/common/languages/iInlayHintsSource.ts";
import type { IInlineCompletionRequest } from "../../../../../editor/common/languages/iInlineCompletionSource.ts";
import type { IInlineValuesRequest, InlineValue } from "../../../../../editor/common/languages/iInlineValuesSource.ts";
import type {
    ILinkedEditingRangeRequest,
    ILinkedEditingRanges,
} from "../../../../../editor/common/languages/iLinkedEditingSource.ts";
import type { ILinkRequest } from "../../../../../editor/common/languages/iLinkSource.ts";
import type { ICoreReference, IReferenceRequest } from "../../../../../editor/common/languages/iReferenceSource.ts";
import type {
    ICoreRenameLocation,
    ICoreRenameResult,
    IRenameRequest,
} from "../../../../../editor/common/languages/iRenameSource.ts";
import type { ISelectionRangeRequest } from "../../../../../editor/common/languages/iSelectionRangeSource.ts";
import {
    type IRangeSemanticTokensRequest,
    type ISemanticTokens,
    type ISemanticTokensEdits,
    type ISemanticTokensRequest,
    isSemanticTokensEdits,
} from "../../../../../editor/common/languages/iSemanticTokensSource.ts";
import type {
    ICoreSignatureHelp,
    ISignatureHelpRequest,
} from "../../../../../editor/common/languages/iSignatureHelpSource.ts";
import type {
    ITypeHierarchyItem,
    ITypeHierarchyRequest,
    ITypeHierarchySession,
} from "../../../../../editor/common/languages/iTypeHierarchySource.ts";
import type { ICoreWorkspaceSymbolLocation } from "../../../../../editor/common/languages/iWorkspaceSymbolSource.ts";
import type { IFoldingRegion } from "../../../../../editor/contrib/folding/iFoldingRegion.ts";
import type { ILogger } from "../../../../../platform/log/common/iLogger.ts";
import type { HostRpc, IHostToSubprocess } from "../../../../api/common/extHostProtocol.ts";
import type { IExtensionInlayHintList } from "../../../../api/common/iExtensionLanguageFeatures.ts";
import type { RequestParams, RequestResult } from "../../../../api/common/rpcEndpoint.ts";
import type {
    IWireCodeLens,
    IWireCodeLensList,
    IWireDocumentLinkList,
    IWireDocumentParams,
    IWireDocumentPasteEditAddress,
    IWireDocumentPasteEditContent,
    IWireDocumentPasteEditList,
    IWireInlineCompletionItem,
    IWireLanguageProviderRegistration,
    IWirePositionParams,
    IWireWorkspaceSymbolProviderRegistration,
    IWireWorkspaceSymbols,
    WireCodeLensCacheId,
    WireInlayHintCacheId,
    WireInlineCompletionCommandId,
} from "../../../../api/common/wireTypes.ts";
import type { IExtensionHostContext, IExtensionHostCustomer } from "../../common/extensionHostCustomer.ts";
import { ProviderRequestBatcher } from "../../common/providerRequestBatcher.ts";
import {
    parseWireCodeLens,
    parseWireCodeLensList,
    parseWireLanguageProviderRegistration,
    parseWireLanguageProviderUnregistration,
    parseWireProviderHandle,
    parseWireWorkspaceSymbolProviderRegistration,
    wireToCoreFoldingRegions,
    wireToCoreInlayHintDetails,
    wireToCoreInlayHints,
    wireToCoreRenameLocation,
    wireToCoreSemanticTokens,
} from "../hostWireParsers.ts";
import { loggingRequest, type RequestTimeouts, type TimedRequestMethod } from "../requestPolicy.ts";

const EMPTY_COMPLETION_RESULT: ICoreCompletionResult = { items: [], isIncomplete: false };

type LanguageRequestMethod =
    | Exclude<TimedRequestMethod, "workspace.willSaveTextDocument">
    | "languages.executeCodeLensCommand"
    | "languages.provideCodeLenses"
    | "languages.resolveCodeLens"
    | "languages.provideInlayHints"
    | "languages.resolveInlayHint"
    | "languages.executeInlayHintCommand"
    | "languages.provideInlineValues"
    | "languages.prepareDocumentPaste"
    | "languages.provideDocumentPasteEdits"
    | "languages.resolveDocumentPasteEdit"
    | "languages.provideCompletionItems"
    | "languages.provideFormattingEdits"
    | "languages.provideDocumentColors"
    | "languages.provideDocumentLinks"
    | "languages.provideDefinition"
    | "languages.provideTypeDefinition"
    | "languages.provideDeclaration"
    | "languages.provideReferences"
    | "languages.provideDocumentSemanticTokens"
    | "languages.provideDocumentRangeSemanticTokens"
    | "languages.provideImplementation"
    | "languages.provideOnTypeFormattingEdits"
    | "languages.prepareCallHierarchy"
    | "languages.provideCallHierarchyIncomingCalls"
    | "languages.provideCallHierarchyOutgoingCalls"
    | "languages.prepareTypeHierarchy"
    | "languages.provideTypeHierarchySupertypes"
    | "languages.provideTypeHierarchySubtypes";

type LanguageResult<K extends LanguageRequestMethod> = RequestResult<IHostToSubprocess, K>;

interface ILanguageRequestOptions<K extends LanguageRequestMethod> {
    /** Reply when there is no spawn, if it isn't `empty` (rename explains the refusal). */
    readonly noHost?: LanguageResult<K>;
    readonly notSynced?: LanguageResult<K>;
    readonly timeoutMs?: number | undefined;
    readonly token?: ICancellationToken | undefined;
    /**
     * An RPC failure is an exception, not `empty`: on failure semantic tokens
     * keep the previous coloring, while an empty reply erases it.
     */
    readonly rethrow?: boolean;
}

/** The provider registry lives for one spawn: providers die with the subprocess. */
export class LanguageFeaturesCustomer extends Disposable implements IExtensionHostCustomer {
    private readonly providers = new Map<number, IWireLanguageProviderRegistration>();
    private readonly workspaceSymbolProviders = new Map<number, IWireWorkspaceSymbolProviderRegistration>();
    private readonly onProvidersChangedEmitter = this.register(new Emitter<void>());

    public readonly onProvidersChanged = this.onProvidersChangedEmitter.event;
    private readonly onDidChangeSemanticTokensEmitter = this.register(new Emitter<number>());
    public readonly onDidChangeSemanticTokens = this.onDidChangeSemanticTokensEmitter.event;
    private readonly onDidChangeInlayHintsEmitter = this.register(new Emitter<number>());
    public readonly onDidChangeInlayHints = this.onDidChangeInlayHintsEmitter.event;
    private readonly onDidChangeCodeLensesEmitter = this.register(new Emitter<number>());
    public readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event;
    private rpc: HostRpc | null = null;
    private readonly inlineCompletionsBatcher = new ProviderRequestBatcher<
        IInlineCompletionRequest,
        readonly IWireInlineCompletionItem[]
    >((handles, req, token) => this.requestInlineCompletionsBatch(handles, req, token), []);
    private readonly foldingBatcher = new ProviderRequestBatcher<IFoldingRequest, readonly IFoldingRegion[]>(
        (handles, req, token) => this.requestFoldingBatch(handles, req, token),
        [],
    );
    private readonly completionBatcher = new ProviderRequestBatcher<ICompletionRequest, ICoreCompletionResult>(
        (handles, req, token) => this.requestCompletionBatch(handles, req, token),
        EMPTY_COMPLETION_RESULT,
    );

    /** @param isSynced requests don't carry text: there is nothing to answer from for an unsynced document */
    public constructor(
        private readonly timeouts: RequestTimeouts,
        private readonly isSynced: (uri: string) => boolean,
        private readonly logger: ILogger | undefined,
    ) {
        super();
    }

    public getProviders(): readonly IWireLanguageProviderRegistration[] {
        return [...this.providers.values()];
    }

    /** No reply timeout — we wait until the caller cancels `token` (see `DEFAULT_REQUEST_TIMEOUTS`). */
    public provideCompletionItems(
        handle: number,
        req: ICompletionRequest,
        token?: ICancellationToken,
    ): Promise<ICoreCompletionResult> {
        return this.completionBatcher.call(handle, req, token);
    }

    private async requestCompletionBatch(
        handles: readonly number[],
        req: ICompletionRequest,
        token: ICancellationToken | undefined,
    ): Promise<readonly ICoreCompletionResult[]> {
        const results = await this.request(
            "languages.provideCompletionItems",
            {
                handles,
                ...positionParams(req),
                // Stryker disable next-line ConditionalExpression: the spread is about payload cleanliness, the RPC JSON transport drops `undefined` keys anyway
                ...(req.triggerKind !== undefined ? { triggerKind: req.triggerKind } : {}),
                // Stryker disable next-line ConditionalExpression: same
                ...(req.triggerCharacter !== undefined ? { triggerCharacter: req.triggerCharacter } : {}),
            },
            [],
            { token },
        );
        // A missing reply element (the batch walk was interrupted by cancellation) is empty for its provider.
        return handles.map((_handle, index) => results.at(index) ?? EMPTY_COMPLETION_RESULT);
    }

    /**
     * With the stock LSP stack this is the ONLY way to get documentation and auto-import:
     * `typescript-language-server` sends them only on request for the selected item.
     * `id` is unique across providers.
     */
    public async resolveCompletionItem(id: string): Promise<ICoreResolvedCompletion | null> {
        return this.request("languages.resolveCompletionItem", { id }, null);
    }

    /**
     * The timeout comes from the request ITSELF (`editor.inlineSuggest.requestTimeout`), not from
     * the host timeouts: those are fixed when the host is created, while this one the user edits in
     * settings.json and expects to take effect without a restart.
     */
    public provideInlineCompletions(
        handle: number,
        req: IInlineCompletionRequest,
        token: ICancellationToken = CancellationTokenNone,
    ): Promise<readonly IWireInlineCompletionItem[]> {
        return this.inlineCompletionsBatcher.call(handle, req, token);
    }

    private async requestInlineCompletionsBatch(
        handles: readonly number[],
        req: IInlineCompletionRequest,
        token: ICancellationToken | undefined,
    ): Promise<readonly (readonly IWireInlineCompletionItem[])[]> {
        // The transport also delivers an expired timeout to the provider as cancellation: otherwise
        // a hung LLM call would keep computing into the void until the subprocess dies.
        const results = await this.request(
            "languages.provideInlineCompletions",
            {
                handles,
                ...positionParams(req),
                triggerKind: req.triggerKind,
                selectedSuggestionInfo: req.selectedSuggestionInfo,
            },
            [],
            { timeoutMs: req.timeoutMs, token },
        );
        return handles.map((_handle, index) => results.at(index) ?? []);
    }

    public executeInlineCompletionCommand(commandId: WireInlineCompletionCommandId): void {
        this.rpc?.notify("languages.executeInlineCompletionCommand", { commandId });
    }

    public releaseInlineCompletions(cacheId: number): void {
        this.rpc?.notify("languages.releaseInlineCompletions", { cacheId });
    }

    public provideFoldingRanges(
        handle: number,
        req: IFoldingRequest,
        token?: ICancellationToken,
    ): Promise<readonly IFoldingRegion[]> {
        return this.foldingBatcher.call(handle, req, token);
    }

    private async requestFoldingBatch(
        handles: readonly number[],
        req: IFoldingRequest,
        token: ICancellationToken | undefined,
    ): Promise<readonly (readonly IFoldingRegion[])[]> {
        const results = await this.request(
            "languages.provideFoldingRanges",
            {
                handles,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
            },
            [],
            { token },
        );
        return handles.map((_handle, index) => wireToCoreFoldingRegions(results.at(index) ?? []));
    }

    public async provideDocumentSymbols(
        handle: number,
        req: IDocumentSymbolRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreDocumentSymbol[]> {
        return this.request(
            "languages.provideDocumentSymbols",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId },
            [],
            { token },
        );
    }

    public getWorkspaceSymbolProviders(): readonly IWireWorkspaceSymbolProviderRegistration[] {
        return [...this.workspaceSymbolProviders.values()];
    }

    public provideWorkspaceSymbols(
        handle: number,
        query: string,
        token?: ICancellationToken,
    ): Promise<IWireWorkspaceSymbols> {
        return this.request(
            "languages.provideWorkspaceSymbols",
            { handle, query },
            { cacheId: 0, symbols: [] },
            { token },
        );
    }

    /** `null`: the provider gave nothing, or the request failed; the symbol's own location stands. */
    public async resolveWorkspaceSymbol(
        handle: number,
        cacheId: number,
        id: number,
        token?: ICancellationToken,
    ): Promise<ICoreWorkspaceSymbolLocation | null> {
        const resolved = await this.request("languages.resolveWorkspaceSymbol", { handle, cacheId, id }, null, {
            token,
        });
        return resolved?.location ?? null;
    }

    public async provideDefinition(
        handle: number,
        req: IDefinitionRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreDefinitionLocation[]> {
        return this.request(
            "languages.provideDefinition",
            {
                handle,
                ...positionParams(req),
            },
            [],
            { token },
        );
    }

    public async provideImplementation(
        handle: number,
        req: IDefinitionRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreDefinitionLocation[]> {
        return this.request(
            "languages.provideImplementation",
            {
                handle,
                ...positionParams(req),
            },
            [],
            { token },
        );
    }

    public async provideTypeDefinition(
        handle: number,
        req: IDefinitionRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreDefinitionLocation[]> {
        return this.request(
            "languages.provideTypeDefinition",
            {
                handle,
                ...positionParams(req),
            },
            [],
            { token },
        );
    }

    public async provideDeclaration(
        handle: number,
        req: IDefinitionRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreDefinitionLocation[]> {
        return this.request(
            "languages.provideDeclaration",
            {
                handle,
                ...positionParams(req),
            },
            [],
            { token },
        );
    }

    public async provideHover(
        handle: number,
        req: IHoverRequest,
        token?: ICancellationToken,
    ): Promise<ICoreHover | undefined> {
        const hover = await this.request(
            "languages.provideHover",
            {
                handle,
                ...positionParams(req),
            },
            null,
            { token },
        );
        return hover ?? undefined;
    }

    public async provideReferences(
        handle: number,
        req: IReferenceRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreReference[]> {
        return this.request(
            "languages.provideReferences",
            {
                handle,
                ...positionParams(req),
                includeDeclaration: req.includeDeclaration,
            },
            [],
            { token },
        );
    }

    public async provideSignatureHelp(
        handle: number,
        req: ISignatureHelpRequest,
        token?: ICancellationToken,
    ): Promise<ICoreSignatureHelp | null> {
        return this.request(
            "languages.provideSignatureHelp",
            {
                handle,
                ...positionParams(req),
                triggerKind: req.triggerKind,
                // The spreads are about payload cleanliness: the RPC JSON transport drops `undefined` keys anyway, hence Stryker disable.
                // Stryker disable next-line ConditionalExpression: see above
                ...(req.triggerCharacter === undefined ? {} : { triggerCharacter: req.triggerCharacter }),
                isRetrigger: req.isRetrigger,
                // Stryker disable next-line ConditionalExpression: see above
                ...(req.activeSignatureHelp === undefined ? {} : { activeSignatureHelp: req.activeSignatureHelp }),
            },
            null,
            { token },
        );
    }

    /** Without `req.range` it's the document provider, with it the range provider, with `req.ranges` its multi-range method. */
    public async provideFormattingEdits(
        handle: number,
        req: IFormattingRequest,
        token?: ICancellationToken,
    ): Promise<readonly ITextEdit[]> {
        return this.request(
            "languages.provideFormattingEdits",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                tabSize: req.tabSize,
                insertSpaces: req.insertSpaces,
                // Stryker disable next-line ConditionalExpression: the spread is about payload cleanliness, the RPC JSON transport drops `undefined` keys anyway
                ...(req.range === undefined ? {} : { range: req.range }),
                // Stryker disable next-line ConditionalExpression: the same payload cleanliness as `range`
                ...(req.ranges === undefined ? {} : { ranges: req.ranges }),
            },
            [],
            { token },
        );
    }

    /** Empty — nothing to change, also when there is no subprocess, the document is not synced or the extension timed out. */
    public async provideOnTypeFormattingEdits(
        handle: number,
        req: IOnTypeFormattingRequest,
        token?: ICancellationToken,
    ): Promise<readonly ITextEdit[]> {
        return this.request(
            "languages.provideOnTypeFormattingEdits",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                line: req.position.line,
                character: req.position.character,
                ch: req.ch,
                tabSize: req.tabSize,
                insertSpaces: req.insertSpaces,
            },
            [],
            { token },
        );
    }

    public async provideCodeActions(
        handle: number,
        req: ICodeActionRequest,
        token?: ICancellationToken,
    ): Promise<readonly ICoreCodeAction[]> {
        return this.request(
            "languages.provideCodeActions",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                range: req.range,
                // Stryker disable next-line ConditionalExpression: the spread is about payload cleanliness, the RPC JSON transport drops `undefined` keys anyway
                ...(req.only === undefined ? {} : { only: req.only }),
            },
            [],
            { token },
        );
    }

    /**
     * Resolve, edits and the action command all happen in the subprocess. `onSave` means
     * the action is applied by the save pipeline: its edits aren't saved per
     * `files.refactoring.autoSave`.
     */
    public async applyCodeAction(id: string, options?: IApplyCodeActionOptions): Promise<boolean> {
        return this.request(
            "languages.applyCodeAction",
            { id, ...(options?.onSave === true ? { onSave: true } : {}) },
            false,
        );
    }

    /** `null` means the core asks the next provider, and at the end falls back to the word under the cursor itself. */
    public async prepareRename(handle: number, req: IRenameRequest): Promise<ICoreRenameLocation | null> {
        const prepared = await this.request("languages.prepareRename", { handle, ...positionParams(req) }, null);
        return prepared === null ? null : wireToCoreRenameLocation(prepared);
    }

    /**
     * Unlike formatting, every refusal comes WITH A MESSAGE: the user typed a name
     * and must learn that nothing happened.
     */
    public async provideRenameEdits(handle: number, req: IRenameRequest, newName: string): Promise<ICoreRenameResult> {
        return this.request(
            "languages.provideRenameEdits",
            { handle, ...positionParams(req), newName },
            { applied: false, error: "Rename timed out" },
            {
                noHost: { applied: false, error: "Rename failed" },
                notSynced: { applied: false, error: "The document is not available to language extensions" },
            },
        );
    }

    public async provideSelectionRanges(
        handle: number,
        req: ISelectionRangeRequest,
        token?: ICancellationToken,
    ): Promise<readonly (readonly IRange[])[]> {
        return this.request(
            "languages.provideSelectionRanges",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId, positions: req.positions },
            [],
            { token },
        );
    }

    /** `null` — nothing at the position, also when there is no subprocess or the token cancelled it. */
    public async prepareCallHierarchy(
        handle: number,
        req: ICallHierarchyRequest,
        token?: ICancellationToken,
    ): Promise<ICallHierarchySession | null> {
        return this.request("languages.prepareCallHierarchy", { handle, ...positionParams(req) }, null, { token });
    }

    public async provideCallHierarchyIncomingCalls(
        handle: number,
        sessionId: number,
        itemId: number,
        token?: ICancellationToken,
    ): Promise<readonly ICallHierarchyIncomingCall[]> {
        return this.request("languages.provideCallHierarchyIncomingCalls", { handle, sessionId, itemId }, [], {
            token,
        });
    }

    public async provideCallHierarchyOutgoingCalls(
        handle: number,
        sessionId: number,
        itemId: number,
        token?: ICancellationToken,
    ): Promise<readonly ICallHierarchyOutgoingCall[]> {
        return this.request("languages.provideCallHierarchyOutgoingCalls", { handle, sessionId, itemId }, [], {
            token,
        });
    }

    public releaseCallHierarchy(handle: number, sessionId: number): void {
        this.rpc?.notify("languages.releaseCallHierarchy", { handle, sessionId });
    }

    /** `null` — nothing at the position, also when there is no subprocess or the token cancelled it. */
    public async prepareTypeHierarchy(
        handle: number,
        req: ITypeHierarchyRequest,
        token?: ICancellationToken,
    ): Promise<ITypeHierarchySession | null> {
        return this.request("languages.prepareTypeHierarchy", { handle, ...positionParams(req) }, null, { token });
    }

    public async provideTypeHierarchySupertypes(
        handle: number,
        sessionId: number,
        itemId: number,
        token?: ICancellationToken,
    ): Promise<readonly ITypeHierarchyItem[]> {
        return this.request("languages.provideTypeHierarchySupertypes", { handle, sessionId, itemId }, [], { token });
    }

    public async provideTypeHierarchySubtypes(
        handle: number,
        sessionId: number,
        itemId: number,
        token?: ICancellationToken,
    ): Promise<readonly ITypeHierarchyItem[]> {
        return this.request("languages.provideTypeHierarchySubtypes", { handle, sessionId, itemId }, [], { token });
    }

    public releaseTypeHierarchy(handle: number, sessionId: number): void {
        this.rpc?.notify("languages.releaseTypeHierarchy", { handle, sessionId });
    }

    /** `null` — the provider declined, also when there is no subprocess, the document is not synced or the extension timed out. */
    public async provideDocumentHighlights(
        handle: number,
        req: IDocumentHighlightRequest,
        token?: ICancellationToken,
    ): Promise<readonly IDocumentHighlight[] | null> {
        return this.request(
            "languages.provideDocumentHighlights",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                line: req.position.line,
                character: req.position.character,
            },
            null,
            { token },
        );
    }

    /** `null` — nothing at the position, also when there is no subprocess, the document is not synced or the extension timed out. */
    public provideEvaluatableExpression(
        handle: number,
        req: IEvaluatableExpressionRequest,
        token?: ICancellationToken,
    ): Promise<IEvaluatableExpression | null> {
        return this.request(
            "languages.provideEvaluatableExpression",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                line: req.position.line,
                character: req.position.character,
            },
            null,
            { token },
        );
    }

    /** `null` — the provider declined, also when there is no subprocess, the document is not synced or the extension timed out. */
    public async provideLinkedEditingRanges(
        handle: number,
        req: ILinkedEditingRangeRequest,
        token?: ICancellationToken,
    ): Promise<ILinkedEditingRanges | null> {
        const answer = await this.request(
            "languages.provideLinkedEditingRanges",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                line: req.position.line,
                character: req.position.character,
            },
            null,
            { token },
        );
        if (answer === null) return null;
        const { ranges, wordPattern, wordPatternFlags } = answer;
        return wordPattern === undefined
            ? { ranges }
            : { ranges, wordPattern: new RegExp(wordPattern, wordPatternFlags) };
    }

    /** `null` — no links, also when there is no subprocess, the document is not synced or the extension timed out. */
    public async provideDocumentLinks(
        handle: number,
        req: ILinkRequest,
        token?: ICancellationToken,
    ): Promise<IWireDocumentLinkList | null> {
        return this.request(
            "languages.provideDocumentLinks",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId },
            null,
            { token },
        );
    }

    /** `null` — no target, also when the link was evicted from the subprocess's cache or the extension timed out. */
    public async resolveDocumentLink(
        handle: number,
        cacheId: number,
        id: number,
        token?: ICancellationToken,
    ): Promise<string | null> {
        return this.request("languages.resolveDocumentLink", { handle, cacheId, id }, null, { token });
    }

    /** `null` — no colors, also when there is no subprocess, the document is not synced or the extension timed out. */
    public async provideDocumentColors(
        handle: number,
        req: IDocumentColorRequest,
        token?: ICancellationToken,
    ): Promise<readonly IColorInformation[] | null> {
        return this.request(
            "languages.provideDocumentColors",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId },
            null,
            { token },
        );
    }

    /** `null` — no hints, also when there is no subprocess, the document is not synced or the token cancelled it. */
    public async provideInlayHints(
        handle: number,
        req: IInlayHintsRequest,
        token?: ICancellationToken,
    ): Promise<IExtensionInlayHintList | null> {
        const wire = await this.request(
            "languages.provideInlayHints",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId, range: req.range },
            null,
            { token },
        );
        return wire === null ? null : { cacheId: wire.cacheId, hints: wireToCoreInlayHints(wire.hints) };
    }

    /** A failure rejects, unlike an empty answer: the core asks again after it. */
    public async resolveInlayHint(
        handle: number,
        cacheId: WireInlayHintCacheId,
        token?: ICancellationToken,
    ): Promise<InlayHintDetails | null> {
        const wire = await this.request("languages.resolveInlayHint", { handle, cacheId }, null, {
            token,
            rethrow: true,
        });
        return wireToCoreInlayHintDetails(wire);
    }

    public releaseInlayHints(handle: number, cacheId: number): void {
        this.rpc?.notify("languages.releaseInlayHints", { handle, cacheId });
    }

    /** As {@link executeCodeLensCommand}: no timeout, the failure is the caller's to show. */
    public executeInlayHintCommand(handle: number, cacheId: WireInlayHintCacheId, part: number): Promise<void> {
        return this.request("languages.executeInlayHintCommand", { handle, cacheId, part }, undefined, {
            rethrow: true,
        });
    }

    /** `null` as for {@link provideDocumentPasteEdits}. No timeout, as upstream: the next copy gives up on this one. */
    public prepareDocumentPaste(
        handle: number,
        { uri, languageId, versionId: version, ranges }: IDocumentPasteRequest,
        token?: ICancellationToken,
    ): Promise<DataTransferEntries | null> {
        const params = { handle, uri, languageId, version, ranges };
        return this.request("languages.prepareDocumentPaste", params, null, { token });
    }

    /**
     * `null` — a plain paste, also when there is no subprocess or the document is not synced. No timeout, as upstream:
     * an edit or a move of the cursor gives up on the provider.
     */
    public provideDocumentPasteEdits(
        handle: number,
        req: IDocumentPasteEditsRequest,
        token?: ICancellationToken,
    ): Promise<IWireDocumentPasteEditList | null> {
        const { uri, languageId, versionId: version, ranges, dataTransfer } = req;
        return this.request(
            "languages.provideDocumentPasteEdits",
            { handle, uri, languageId, version, ranges, dataTransfer },
            null,
            { token },
        );
    }

    public resolveDocumentPasteEdit(
        handle: number,
        cacheId: IWireDocumentPasteEditAddress["cacheId"],
        token?: ICancellationToken,
    ): Promise<IWireDocumentPasteEditContent | null> {
        return this.request("languages.resolveDocumentPasteEdit", { handle, cacheId }, null, { token, rethrow: true });
    }

    public releaseDocumentPasteEdits(handle: number, cacheId: number): void {
        this.rpc?.notify("languages.releaseDocumentPasteEdits", { handle, cacheId });
    }

    /** `null` — no values, also when there is no subprocess, the document is not synced or the token cancelled it. */
    public provideInlineValues(
        handle: number,
        req: IInlineValuesRequest,
        token?: ICancellationToken,
    ): Promise<readonly InlineValue[] | null> {
        return this.request(
            "languages.provideInlineValues",
            {
                handle,
                uri: req.uri,
                languageId: req.languageId,
                version: req.versionId,
                viewPort: req.viewPort,
                context: req.context,
            },
            null,
            { token },
        );
    }

    /** `null` — no lenses, also when there is no subprocess, the document is not synced or the token cancelled it. */
    public async provideCodeLenses(
        handle: number,
        req: ICodeLensRequest,
        token?: ICancellationToken,
    ): Promise<IWireCodeLensList | null> {
        const wire = await this.request(
            "languages.provideCodeLenses",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId },
            null,
            { token },
        );
        return wire === null ? null : parseWireCodeLensList(wire);
    }

    public async resolveCodeLens(
        handle: number,
        cacheId: WireCodeLensCacheId,
        token?: ICancellationToken,
    ): Promise<IWireCodeLens | null> {
        const wire = await this.request("languages.resolveCodeLens", { handle, cacheId }, null, { token });
        return parseWireCodeLens(wire);
    }

    public releaseCodeLenses(handle: number, cacheId: number): void {
        this.rpc?.notify("languages.releaseCodeLenses", { handle, cacheId });
    }

    /** No timeout, and the failure of the command is the caller's to show. No subprocess: nothing to run. */
    public executeCodeLensCommand(handle: number, cacheId: WireCodeLensCacheId): Promise<void> {
        return this.request("languages.executeCodeLensCommand", { handle, cacheId }, undefined, { rethrow: true });
    }

    /**
     * The reply `resultId` is its id in the subprocess as a string (upstream
     * `MainThreadDocumentSemanticTokensProvider`). No timeout, like upstream:
     * an unneeded request is cancelled by the token.
     */
    public async provideDocumentSemanticTokens(
        handle: number,
        req: ISemanticTokensRequest,
        previousResultId: number,
        token?: ICancellationToken,
    ): Promise<ISemanticTokens | ISemanticTokensEdits | null> {
        const result = await this.request(
            "languages.provideDocumentSemanticTokens",
            { handle, uri: req.uri, languageId: req.languageId, version: req.versionId, previousResultId },
            null,
            { token, rethrow: true },
        );
        return wireToCoreSemanticTokens(result);
    }

    public async provideDocumentRangeSemanticTokens(
        handle: number,
        req: IRangeSemanticTokensRequest,
        token?: ICancellationToken,
    ): Promise<ISemanticTokens | null> {
        const result = wireToCoreSemanticTokens(
            await this.request(
                "languages.provideDocumentRangeSemanticTokens",
                { handle, uri: req.uri, languageId: req.languageId, version: req.versionId, range: req.range },
                null,
                { token, rethrow: true },
            ),
        );
        if (result !== null && isSemanticTokensEdits(result)) throw new Error("Unexpected");
        return result;
    }

    public releaseDocumentSemanticTokens(handle: number, resultId: number): void {
        this.rpc?.notify("languages.releaseDocumentSemanticTokens", { handle, resultId });
    }

    /**
     * The reply has the shape from the protocol map: the subprocess serializer guarantees it,
     * the host doesn't re-check. `empty` means no one to ask, the timeout expired, or RPC failed.
     */
    private async request<K extends LanguageRequestMethod>(
        method: K,
        params: RequestParams<IHostToSubprocess, K>,
        empty: LanguageResult<K>,
        options: ILanguageRequestOptions<K> = {},
    ): Promise<LanguageResult<K>> {
        const rpc = this.rpc;
        if (rpc === null) return options.noHost ?? empty;
        // Without `uri` it's resolve/apply by id from the subprocess cache.
        const { uri } = params as Partial<IWireDocumentParams>;
        if (uri !== undefined && !this.isSynced(uri)) return options.notSynced ?? empty;
        // A method without a row in the timeout table (completion) waits without a timeout.
        const timeouts: Partial<Record<LanguageRequestMethod, number>> = this.timeouts;
        const { timeoutMs = timeouts[method], token } = options;
        try {
            return await loggingRequest(rpc, this.logger)(method, params, {
                timeoutMs,
                ...(token === undefined ? {} : { token }),
            });
        } catch (err) {
            if (options.rethrow === true) throw err;
            return empty;
        }
    }

    public attach({ rpc }: IExtensionHostContext): IDisposable {
        this.rpc = rpc;
        const store = new DisposableStore();
        store.add(
            rpc.handleNotification("languages.register", (params) => {
                const registration = parseWireLanguageProviderRegistration(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (registration === null) return;
                this.providers.set(registration.handle, registration);
                this.onProvidersChangedEmitter.fire();
            }),
        );
        store.add(
            rpc.handleNotification("languages.registerWorkspaceSymbol", (params) => {
                const registration = parseWireWorkspaceSymbolProviderRegistration(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (registration === null) return;
                this.workspaceSymbolProviders.set(registration.handle, registration);
                this.onProvidersChangedEmitter.fire();
            }),
        );
        store.add(
            rpc.handleNotification("languages.didChangeSemanticTokens", (params) => {
                const parsed = parseWireProviderHandle(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (parsed !== null && this.providers.has(parsed.handle)) {
                    this.onDidChangeSemanticTokensEmitter.fire(parsed.handle);
                }
            }),
        );
        store.add(
            rpc.handleNotification("languages.didChangeInlayHints", (params) => {
                const parsed = parseWireProviderHandle(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (parsed !== null && this.providers.has(parsed.handle)) {
                    this.onDidChangeInlayHintsEmitter.fire(parsed.handle);
                }
            }),
        );
        store.add(
            rpc.handleNotification("languages.didChangeCodeLenses", (params) => {
                const parsed = parseWireProviderHandle(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (parsed !== null && this.providers.has(parsed.handle)) {
                    this.onDidChangeCodeLensesEmitter.fire(parsed.handle);
                }
            }),
        );
        store.add(
            rpc.handleNotification("languages.unregister", (params) => {
                const unregistration = parseWireLanguageProviderUnregistration(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` before the event — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (unregistration === null) return;
                const removed = this.providers.delete(unregistration.handle);
                if (!this.workspaceSymbolProviders.delete(unregistration.handle) && !removed) return;
                this.onProvidersChangedEmitter.fire();
            }),
        );
        store.add({
            dispose: () => {
                this.rpc = null;
                if (this.providers.size === 0 && this.workspaceSymbolProviders.size === 0) return;
                this.providers.clear();
                this.workspaceSymbolProviders.clear();
                this.onProvidersChangedEmitter.fire();
            },
        });
        return store;
    }
}

function positionParams(
    req: Pick<ICompletionRequest, "uri" | "languageId" | "versionId" | "line" | "character">,
): IWirePositionParams {
    return {
        uri: req.uri,
        languageId: req.languageId,
        version: req.versionId,
        line: req.line,
        character: req.character,
    };
}
