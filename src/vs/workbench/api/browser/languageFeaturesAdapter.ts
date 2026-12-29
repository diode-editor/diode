import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import { CancellationError } from "../../../base/common/errorSerialization.ts";
import type { Event } from "../../../base/common/event.ts";
import { Disposable, type IDisposable } from "../../../base/common/lifecycle.ts";
import type { CodeLens } from "../../../editor/common/languages/iCodeLensSource.ts";
import type {
    DocumentPasteEdit,
    IDocumentPasteEditContent,
    IDocumentPasteRequest,
} from "../../../editor/common/languages/iDocumentPasteEditSource.ts";
import type { InlayHint } from "../../../editor/common/languages/iInlayHintsSource.ts";
import type { ICoreInlineCompletionItem } from "../../../editor/common/languages/iInlineCompletionSource.ts";
import type { ICoreWorkspaceSymbol } from "../../../editor/common/languages/iWorkspaceSymbolSource.ts";
import type { ILanguageFeaturesService } from "../../../editor/common/services/languageFeatures.ts";
import type { IExtensionInlayHint, IExtensionLanguageFeaturesBridge } from "../common/iExtensionLanguageFeatures.ts";
import type {
    IWireCodeLens,
    IWireDocumentPasteEditAddress,
    IWireDocumentPasteEditContent,
    IWireInlineCompletionItem,
    IWireLanguageProviderRegistration,
    IWireSemanticTokensLegend,
    IWireWorkspaceSymbol,
    IWireWorkspaceSymbolProviderRegistration,
    WireCodeLensCacheId,
    WireInlayHintCacheId,
    WireInlineCompletionCommandId,
    WireLanguageFeatureKind,
} from "../common/wireTypes.ts";

import { toWorkspaceEdit } from "./editorOptionsServiceAdapter.ts";

const EMPTY_LEGEND: IWireSemanticTokensLegend = { tokenTypes: [], tokenModifiers: [] };

/** The core hands the items back to release their answer, with the address on them. */
interface IExtensionInlineCompletion extends ICoreInlineCompletionItem {
    readonly commandId?: WireInlineCompletionCommandId;
}

/** Upstream `ICodeLensDto`: the core hands the lens back to resolve it, with the address on it. */
interface IExtensionCodeLens extends CodeLens {
    readonly cacheId: WireCodeLensCacheId;
}

/** Upstream `IPasteEditDto`: the core hands the edit back to resolve it, with the address on it. */
interface IExtensionDocumentPasteEdit extends DocumentPasteEdit {
    readonly cacheId: IWireDocumentPasteEditAddress["cacheId"];
}

/** `null` — the additional edit asks for a file operation we refuse, see {@link toWorkspaceEdit}. */
function toCorePasteEditContent(wire: IWireDocumentPasteEditContent): IDocumentPasteEditContent | null {
    if (wire.additionalEdit === undefined) return { insertText: wire.insertText };
    const additionalEdit = toWorkspaceEdit(wire.additionalEdit);
    return additionalEdit === null ? null : { insertText: wire.insertText, additionalEdit };
}

/** The core hands the symbol back to resolve it, with the address on it. */
interface IExtensionWorkspaceSymbol extends IWireWorkspaceSymbol {
    readonly cacheId: number;
}

interface ILiveRegistration<T> {
    readonly source: T;
    readonly disposable: IDisposable;
}

/**
 * Like upstream `MainThreadLanguageFeatures`. The set is rebuilt on the bridge event, not from
 * deltas: the adapter may appear after the first registrations, and subprocess death is one event.
 */
export class LanguageFeaturesAdapter extends Disposable {
    private readonly registrations = new Map<number, ILiveRegistration<IWireLanguageProviderRegistration>>();
    private readonly workspaceSymbolRegistrations = new Map<
        number,
        ILiveRegistration<IWireWorkspaceSymbolProviderRegistration>
    >();

    public constructor(
        private readonly bridge: IExtensionLanguageFeaturesBridge,
        private readonly languageFeatures: ILanguageFeaturesService,
        private readonly extensionDisplayName: (extensionId: string) => string | undefined = () => undefined,
    ) {
        super();
        this.register(
            this.bridge.onLanguageProvidersChanged(() => {
                this.sync();
            }),
        );
        this.register({
            dispose: () => {
                for (const live of this.registrations.values()) live.disposable.dispose();
                for (const live of this.workspaceSymbolRegistrations.values()) live.disposable.dispose();
            },
        });
        // The subprocess may have declared providers before the adapter was created.
        this.sync();
    }

    private sync(): void {
        syncRegistrations(this.registrations, this.bridge.getLanguageProviders(), (reg) => this.registerProxy(reg));
        syncRegistrations(this.workspaceSymbolRegistrations, this.bridge.getWorkspaceSymbolProviders(), (reg) =>
            this.registerWorkspaceSymbolProxy(reg),
        );
    }

    private registerWorkspaceSymbolProxy({
        handle,
        supportsResolve,
    }: IWireWorkspaceSymbolProviderRegistration): IDisposable {
        return this.languageFeatures.workspaceSymbolProvider.register({
            provideWorkspaceSymbols: async (query, token) => {
                const { cacheId, symbols } = await this.bridge.provideWorkspaceSymbols(handle, query, token);
                return symbols.map((symbol): IExtensionWorkspaceSymbol => ({ ...symbol, cacheId }));
            },
            ...(supportsResolve
                ? {
                      resolveWorkspaceSymbol: (symbol: ICoreWorkspaceSymbol, token: ICancellationToken) => {
                          const { cacheId, id } = symbol as IExtensionWorkspaceSymbol;
                          return this.bridge.resolveWorkspaceSymbol(handle, cacheId, id, token);
                      },
                  }
                : {}),
        });
    }

    private readonly proxyFactories: Readonly<
        Record<WireLanguageFeatureKind, (reg: IWireLanguageProviderRegistration) => IDisposable>
    > = {
        hover: ({ handle, selector }) =>
            this.languageFeatures.hoverProvider.register(selector, {
                provideHover: (request, token) => this.bridge.provideHover(handle, request, token),
            }),
        definition: ({ handle, selector }) =>
            this.languageFeatures.definitionProvider.register(selector, {
                provideDefinition: (request, token) => this.bridge.provideDefinition(handle, request, token),
            }),
        implementation: ({ handle, selector }) =>
            this.languageFeatures.implementationProvider.register(selector, {
                provideImplementation: (request, token) => this.bridge.provideImplementation(handle, request, token),
            }),
        typeDefinition: ({ handle, selector }) =>
            this.languageFeatures.typeDefinitionProvider.register(selector, {
                provideTypeDefinition: (request, token) => this.bridge.provideTypeDefinition(handle, request, token),
            }),
        declaration: ({ handle, selector }) =>
            this.languageFeatures.declarationProvider.register(selector, {
                provideDeclaration: (request, token) => this.bridge.provideDeclaration(handle, request, token),
            }),
        references: ({ handle, selector }) =>
            this.languageFeatures.referenceProvider.register(selector, {
                provideReferences: (request, token) => this.bridge.provideReferences(handle, request, token),
            }),
        signatureHelp: ({ handle, selector, triggerCharacters = [], retriggerCharacters = [] }) =>
            this.languageFeatures.signatureHelpProvider.register(selector, {
                triggerCharacters,
                retriggerCharacters,
                provideSignatureHelp: (request, token) => this.bridge.provideSignatureHelp(handle, request, token),
            }),
        completion: ({ handle, selector, triggerCharacters = [] }) =>
            this.languageFeatures.completionProvider.register(selector, {
                triggerCharacters,
                provideCompletionItems: (request, token) => this.bridge.provideCompletionItems(handle, request, token),
                resolveCompletionItem: (id) => this.bridge.resolveCompletionItem(id),
            }),
        formatting: ({ handle, selector, extensionId }) =>
            this.languageFeatures.documentFormattingEditProvider.register(selector, {
                extensionId,
                provideDocumentFormattingEdits: (request, token) =>
                    this.bridge.provideFormattingEdits(handle, request, token),
            }),
        // Like upstream `$registerRangeFormattingSupport`: the multi-range method exists only with `supportRanges`.
        rangeFormatting: ({ handle, selector, extensionId, supportRanges }) =>
            this.languageFeatures.documentRangeFormattingEditProvider.register(selector, {
                extensionId,
                provideDocumentRangeFormattingEdits: (request, token) =>
                    this.bridge.provideFormattingEdits(handle, request, token),
                ...(supportRanges === true
                    ? {
                          provideDocumentRangesFormattingEdits: (request, token) =>
                              this.bridge.provideFormattingEdits(handle, request, token),
                      }
                    : {}),
            }),
        onTypeFormatting: ({ handle, selector, triggerCharacters = [] }) =>
            this.languageFeatures.onTypeFormattingEditProvider.register(selector, {
                triggerCharacters,
                provideOnTypeFormattingEdits: (request, token) =>
                    this.bridge.provideOnTypeFormattingEdits(handle, request, token),
            }),
        codeActions: ({ handle, selector, providedCodeActionKinds = [] }) =>
            this.languageFeatures.codeActionProvider.register(selector, {
                providedCodeActionKinds,
                provideCodeActions: (request, token) => this.bridge.provideCodeActions(handle, request, token),
                applyCodeAction: (id, options) => this.bridge.applyCodeAction(id, options),
            }),
        folding: ({ handle, selector }) =>
            this.languageFeatures.foldingRangeProvider.register(selector, {
                provideFoldingRanges: (request, token) => this.bridge.provideFoldingRanges(handle, request, token),
            }),
        documentSymbol: ({ handle, selector }) =>
            this.languageFeatures.documentSymbolProvider.register(selector, {
                provideDocumentSymbols: (request, token) => this.bridge.provideDocumentSymbols(handle, request, token),
            }),
        inlineCompletions: ({ handle, selector }) =>
            this.languageFeatures.inlineCompletionsProvider.register(selector, {
                provideInlineCompletions: async (request, token) =>
                    (await this.bridge.provideInlineCompletions(handle, request, token)).map((item) =>
                        this.toCoreInlineCompletion(item),
                    ),
                disposeInlineCompletions: (items: readonly IExtensionInlineCompletion[]) => {
                    // One answer has one `cacheId`; an answer without commands has nothing to release.
                    const commandId = items.find((item) => item.commandId !== undefined)?.commandId;
                    if (commandId !== undefined) this.bridge.releaseInlineCompletions(commandId[0]);
                },
            }),
        rename: ({ handle, selector }) =>
            this.languageFeatures.renameProvider.register(selector, {
                prepareRename: (request) => this.bridge.prepareRename(handle, request),
                provideRenameEdits: (request, newName) => this.bridge.provideRenameEdits(handle, request, newName),
            }),
        selectionRange: ({ handle, selector }) =>
            this.languageFeatures.selectionRangeProvider.register(selector, {
                provideSelectionRanges: (request, token) => this.bridge.provideSelectionRanges(handle, request, token),
            }),
        documentHighlight: ({ handle, selector }) =>
            this.languageFeatures.documentHighlightProvider.register(selector, {
                provideDocumentHighlights: (request, token) =>
                    this.bridge.provideDocumentHighlights(handle, request, token),
            }),
        evaluatableExpression: ({ handle, selector }) =>
            this.languageFeatures.evaluatableExpressionProvider.register(selector, {
                provideEvaluatableExpression: (request, token) =>
                    this.bridge.provideEvaluatableExpression(handle, request, token),
            }),
        linkedEditingRange: ({ handle, selector }) =>
            this.languageFeatures.linkedEditingRangeProvider.register(selector, {
                provideLinkedEditingRanges: (request, token) =>
                    this.bridge.provideLinkedEditingRanges(handle, request, token),
            }),
        documentLink: ({ handle, selector, hasResolve }) =>
            this.languageFeatures.documentLinkProvider.register(selector, {
                provideLinks: async (request, token) => {
                    const list = await this.bridge.provideDocumentLinks(handle, request, token);
                    return list?.links.map(({ id, range, target, tooltip }) => ({
                        range,
                        url: target,
                        tooltip,
                        resolve:
                            hasResolve === true
                                ? (resolveToken) =>
                                      this.bridge.resolveDocumentLink(handle, list.cacheId, id, resolveToken)
                                : undefined,
                    }));
                },
            }),
        color: ({ handle, selector }) =>
            this.languageFeatures.colorProvider.register(selector, {
                provideDocumentColors: (request, token) => this.bridge.provideDocumentColors(handle, request, token),
            }),
        callHierarchy: ({ handle, selector }) =>
            this.languageFeatures.callHierarchyProvider.register(selector, {
                prepareCallHierarchy: (request, token) => this.bridge.prepareCallHierarchy(handle, request, token),
                provideIncomingCalls: (sessionId, itemId, token) =>
                    this.bridge.provideCallHierarchyIncomingCalls(handle, sessionId, itemId, token),
                provideOutgoingCalls: (sessionId, itemId, token) =>
                    this.bridge.provideCallHierarchyOutgoingCalls(handle, sessionId, itemId, token),
                releaseCallHierarchy: (sessionId) => {
                    this.bridge.releaseCallHierarchy(handle, sessionId);
                },
            }),
        typeHierarchy: ({ handle, selector }) =>
            this.languageFeatures.typeHierarchyProvider.register(selector, {
                prepareTypeHierarchy: (request, token) => this.bridge.prepareTypeHierarchy(handle, request, token),
                provideSupertypes: (sessionId, itemId, token) =>
                    this.bridge.provideTypeHierarchySupertypes(handle, sessionId, itemId, token),
                provideSubtypes: (sessionId, itemId, token) =>
                    this.bridge.provideTypeHierarchySubtypes(handle, sessionId, itemId, token),
                releaseTypeHierarchy: (sessionId) => {
                    this.bridge.releaseTypeHierarchy(handle, sessionId);
                },
            }),
        // Upstream `MainThreadPasteEditProvider`.
        documentPasteEdit: ({
            handle,
            selector,
            copyMimeTypes,
            pasteMimeTypes = [],
            providedPasteEditKinds = [],
            hasResolve,
            extensionId = "",
        }) =>
            this.languageFeatures.documentPasteEditProvider.register(selector, {
                copyMimeTypes: copyMimeTypes ?? [],
                ...(copyMimeTypes === undefined
                    ? {}
                    : {
                          prepareDocumentPaste: (request: IDocumentPasteRequest, token: ICancellationToken) =>
                              this.bridge.prepareDocumentPaste(handle, request, token),
                      }),
                pasteMimeTypes,
                providedPasteEditKinds,
                provideDocumentPasteEdits: async (request, token) => {
                    const list = await this.bridge.provideDocumentPasteEdits(handle, request, token);
                    if (list === null) return null;
                    const extension = this.extensionDisplayName(extensionId) ?? extensionId;
                    return {
                        edits: list.edits.flatMap(({ index, title, kind, yieldTo, ...content }) => {
                            const core = toCorePasteEditContent(content);
                            if (core === null) return [];
                            return {
                                ...core,
                                title: title ?? `Paste using '${extension}' extension`,
                                kind,
                                yieldTo,
                                cacheId: [list.cacheId, index],
                            } satisfies IExtensionDocumentPasteEdit;
                        }),
                        dispose: () => {
                            this.bridge.releaseDocumentPasteEdits(handle, list.cacheId);
                        },
                    };
                },
                ...(hasResolve === true
                    ? {
                          resolveDocumentPasteEdit: async (edit: DocumentPasteEdit, token: ICancellationToken) => {
                              const { cacheId } = edit as IExtensionDocumentPasteEdit;
                              const wire = await this.bridge.resolveDocumentPasteEdit(handle, cacheId, token);
                              const content = wire === null ? null : toCorePasteEditContent(wire);
                              if (content === null) throw new Error(`Cannot resolve the paste edit '${edit.title}'`);
                              return { ...edit, ...content };
                          },
                      }
                    : {}),
            }),
        inlineValues: ({ handle, selector }) =>
            this.languageFeatures.inlineValuesProvider.register(selector, {
                provideInlineValues: (request, token) => this.bridge.provideInlineValues(handle, request, token),
            }),
        // Upstream `MainThreadLanguageFeatures.$registerInlayHintsProvider`.
        inlayHints: ({ handle, selector, hasOnDidChange, hasResolve, extensionId }) =>
            this.languageFeatures.inlayHintsProvider.register(selector, {
                displayName:
                    extensionId === undefined ? undefined : (this.extensionDisplayName(extensionId) ?? extensionId),
                ...(hasOnDidChange === true ? { onDidChangeInlayHints: this.inlayHintsChangeEvent(handle) } : {}),
                provideInlayHints: async (model, range, token) => {
                    const request = {
                        uri: model.uri.toString(),
                        languageId: model.languageId,
                        versionId: model.document.versionId,
                        range,
                    };
                    const list = await this.bridge.provideInlayHints(handle, request, token);
                    if (list === null) return null;
                    return {
                        hints: list.hints.map((hint) => ({
                            ...hint,
                            label: this.runnableHintLabel(handle, hint.cacheId, hint.label),
                        })),
                        dispose: () => {
                            this.bridge.releaseInlayHints(handle, list.cacheId);
                        },
                    };
                },
                ...(hasResolve === true
                    ? {
                          resolveInlayHint: async (hint: InlayHint, token: ICancellationToken) => {
                              const { cacheId } = hint as IExtensionInlayHint;
                              const details = await this.bridge.resolveInlayHint(handle, cacheId, token);
                              if (token.isCancellationRequested) throw new CancellationError();
                              if (details === null) return hint;
                              return {
                                  ...hint,
                                  ...details,
                                  label: this.runnableHintLabel(handle, cacheId, details.label),
                              };
                          },
                      }
                    : {}),
            }),
        // Upstream `MainThreadCodeLensProvider`, always able to resolve: the subprocess knows whether the provider can.
        codeLens: ({ handle, selector, hasOnDidChange }) =>
            this.languageFeatures.codeLensProvider.register(selector, {
                ...(hasOnDidChange === true ? { onDidChange: this.codeLensChangeEvent(handle) } : {}),
                provideCodeLenses: async (model, token) => {
                    const request = {
                        uri: model.uri.toString(),
                        languageId: model.languageId,
                        versionId: model.document.versionId,
                    };
                    const list = await this.bridge.provideCodeLenses(handle, request, token);
                    if (list === null) return null;
                    return {
                        lenses: list.lenses.map((lens) => this.toCoreCodeLens(handle, lens)),
                        dispose: () => {
                            this.bridge.releaseCodeLenses(handle, list.cacheId);
                        },
                    };
                },
                resolveCodeLens: async (_model, lens, token) => {
                    const { cacheId } = lens as IExtensionCodeLens;
                    const resolved = await this.bridge.resolveCodeLens(handle, cacheId, token);
                    return resolved === null ? null : this.toCoreCodeLens(handle, resolved);
                },
            }),
        // Upstream `MainThreadDocumentSemanticTokensProvider`: the result id is a
        // string in the core and a number on the wire; "no previous" is 0.
        semanticTokens: ({ handle, selector, legend = EMPTY_LEGEND, hasOnDidChange }) =>
            this.languageFeatures.documentSemanticTokensProvider.register(selector, {
                ...(hasOnDidChange === true ? { onDidChange: this.semanticTokensChangeEvent(handle) } : {}),
                getLegend: () => legend,
                provideDocumentSemanticTokens: (request, lastResultId, token) =>
                    this.bridge.provideDocumentSemanticTokens(
                        handle,
                        request,
                        lastResultId === null ? 0 : parseInt(lastResultId, 10),
                        token,
                    ),
                releaseDocumentSemanticTokens: (resultId) => {
                    if (resultId !== undefined && resultId !== "") {
                        this.bridge.releaseDocumentSemanticTokens(handle, parseInt(resultId, 10));
                    }
                },
            }),
        rangeSemanticTokens: ({ handle, selector, legend = EMPTY_LEGEND, hasOnDidChange }) =>
            this.languageFeatures.documentRangeSemanticTokensProvider.register(selector, {
                ...(hasOnDidChange === true ? { onDidChange: this.semanticTokensChangeEvent(handle) } : {}),
                getLegend: () => legend,
                provideDocumentRangeSemanticTokens: (request, token) =>
                    this.bridge.provideDocumentRangeSemanticTokens(handle, request, token),
            }),
    };

    private semanticTokensChangeEvent(handle: number): Event<void> {
        return (listener) =>
            this.bridge.onDidChangeSemanticTokens((changed) => {
                if (changed === handle) listener();
            });
    }

    private inlayHintsChangeEvent(handle: number): Event<void> {
        return (listener) =>
            this.bridge.onDidChangeInlayHints((changed) => {
                if (changed === handle) listener();
            });
    }

    private codeLensChangeEvent(handle: number): Event<void> {
        return (listener) =>
            this.bridge.onDidChangeCodeLenses((changed) => {
                if (changed === handle) listener();
            });
    }

    private toCoreCodeLens(handle: number, { cacheId, range, command }: IWireCodeLens): IExtensionCodeLens {
        return {
            cacheId,
            range,
            ...(command === undefined
                ? {}
                : { command: { ...command, run: () => this.bridge.executeCodeLensCommand(handle, cacheId) } }),
        };
    }

    private toCoreInlineCompletion(item: IWireInlineCompletionItem): IExtensionInlineCompletion {
        const { commandId } = item;
        if (commandId === undefined) return item;
        return {
            ...item,
            command: {
                run: () => {
                    this.bridge.executeInlineCompletionCommand(commandId);
                },
            },
        };
    }

    /** The commands of the parts run in the subprocess, by the address of the part. */
    private runnableHintLabel(
        handle: number,
        cacheId: WireInlayHintCacheId,
        label: InlayHint["label"],
    ): InlayHint["label"] {
        if (typeof label === "string") return label;
        return label.map((part, index) =>
            part.command === undefined
                ? part
                : {
                      ...part,
                      command: {
                          ...part.command,
                          run: () => this.bridge.executeInlayHintCommand(handle, cacheId, index),
                      },
                  },
        );
    }

    private registerProxy(reg: IWireLanguageProviderRegistration): IDisposable {
        return this.proxyFactories[reg.kind](reg);
    }
}

function syncRegistrations<T extends { readonly handle: number }>(
    registrations: Map<number, ILiveRegistration<T>>,
    providers: readonly T[],
    register: (registration: T) => IDisposable,
): void {
    const wanted = new Map(providers.map((reg) => [reg.handle, reg]));

    for (const [handle, live] of registrations) {
        // The same handle with a different registration (the subprocess restarted and
        // hands out handles anew): drop the old proxy and install a new one.
        if (wanted.get(handle) === live.source) continue;
        live.disposable.dispose();
        registrations.delete(handle);
    }

    for (const [handle, reg] of wanted) {
        if (registrations.has(handle)) continue;
        registrations.set(handle, { source: reg, disposable: register(reg) });
    }
}
