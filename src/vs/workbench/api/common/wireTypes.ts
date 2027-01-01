import { Uri } from "../../../base/common/uri.ts";
import type { CursorChangeSource } from "../../../editor/common/core/cursorChangeSource.ts";
import type { IPosition } from "../../../editor/common/core/iPosition.ts";
import { createRange, type IRange } from "../../../editor/common/core/iRange.ts";
import type { ITextEdit } from "../../../editor/common/core/iTextEdit.ts";
import type { CompletionTriggerKind } from "../../../editor/common/languages/iCompletionSource.ts";
import type {
    DataTransferEntries,
    DocumentPasteTriggerKind,
} from "../../../editor/common/languages/iDocumentPasteEditSource.ts";
import type {
    ICoreInlineCompletionItem,
    ISelectedSuggestionInfo,
} from "../../../editor/common/languages/iInlineCompletionSource.ts";
import type { IInlineValueContext } from "../../../editor/common/languages/iInlineValuesSource.ts";
import type {
    ICoreSignatureHelp,
    SignatureHelpTriggerKind,
} from "../../../editor/common/languages/iSignatureHelpSource.ts";
import type {
    ICoreWorkspaceSymbol,
    ICoreWorkspaceSymbolLocation,
} from "../../../editor/common/languages/iWorkspaceSymbolSource.ts";
import type { IConfigurationData } from "../../../platform/configuration/common/iConfigurationService.ts";
import type { ILanguageConfiguration } from "../../../platform/extensions/common/iLanguageConfiguration.ts";
import type {
    EnvironmentVariableMutatorType,
    IEnvironmentVariableCollectionDescription,
    IEnvironmentVariableMutator,
    IEnvironmentVariableScope,
    SerializableEnvironmentDescriptionMap,
    SerializableEnvironmentVariableCollection,
} from "../../../platform/terminal/common/environmentVariable.ts";

import type { IWireThemeIcon } from "./treeViewWireTypes.ts";
import type { LogLevel } from "./vscodeTypes.ts";

/** `setEndOfLine` is the whole document's `vscode.EndOfLine`: 1=LF, 2=CRLF. */
export type WireTextEdit = ITextEdit | { readonly setEndOfLine: 1 | 2 };

export interface IWireWillSaveParams {
    readonly uri: string;
    readonly languageId: string;
    readonly version: number;
    readonly isDirty: boolean;
    /** `vscode.TextDocumentSaveReason` (1=Manual, 2=AfterDelay, 3=FocusOut). */
    readonly reason: number;
    /** `vscode.EndOfLine`: 1=LF, 2=CRLF. */
    readonly eol: number;
    /** An id from SUPPORTED_ENCODINGS ("windows1251"). */
    readonly encoding?: string;
}

export interface IWireDidSaveParams {
    readonly uri: string;
    readonly languageId: string;
}

/** Without listeners the host skips will/did-save over RPC. */
export interface IWireSubscriptions {
    readonly willSave: boolean;
    readonly didSave: boolean;
}

export interface IWireWorkspaceFolder {
    readonly uri: string;
    readonly name: string;
    readonly index: number;
}

/** The whole new set: the subprocess computes what was added and removed. */
export interface IWireWorkspaceFoldersChanged {
    /** With the layers of the new set: a folder without settings changes no key, so no `configurationChanged` brings it. */
    readonly configuration: IConfigurationData;
    readonly settingIds: readonly string[];
    readonly workspaceFolders: readonly IWireWorkspaceFolder[];
    /** The settings the new folders changed: their event fires before the folders event, over the new folders. */
    readonly affectedKeys?: readonly string[];
}

export interface IWireWorkspaceInitialize {
    readonly configuration: IConfigurationData;
    /**
     * Ids of the registered settings, core and extensions' (upstream `IConfigurationInitData.configurationScopes`):
     * the layers carry `[lang]` sections as nested trees, and `get('[lang]')` restores the ids by them.
     */
    readonly settingIds: readonly string[];
    readonly workspaceFolders: readonly IWireWorkspaceFolder[];
    /** Absent when the window is not opened from a `.code-workspace`. */
    readonly workspaceFile?: string;
    /** A path, not a uri: `user-data/User`, where settings are always utf-8 for `workspace.decode`/`encode`. */
    readonly userRoamingDataHome?: string;
}

export interface IWireConfigurationChanged {
    readonly configuration: IConfigurationData;
    /**
     * Ids of the registered settings, core and extensions' (upstream `IConfigurationInitData.configurationScopes`):
     * the layers carry `[lang]` sections as nested trees, and `get('[lang]')` restores the ids by them.
     */
    readonly settingIds: readonly string[];
    readonly affectedKeys: readonly string[];
}

/** Upstream `ConfigurationTarget`; when absent, the host derives the target (`deriveConfigurationTarget`). */
export type WireConfigurationTarget = "user" | "workspace" | "workspaceFolder";

/**
 * `key` is the full dotted key; no `value` removes the key (`$removeConfigurationOption`).
 * `resource` and `languageId` are the `getConfiguration` scope: the `workspaceFolder` target finds its folder by the
 * resource. `overrideInLanguage` is the last argument of `update`.
 */
export interface IWireConfigurationUpdate {
    readonly key: string;
    readonly value?: unknown;
    readonly target?: WireConfigurationTarget;
    readonly resource?: string;
    readonly languageId?: string;
    readonly overrideInLanguage?: boolean;
}

export function isFiniteNumber(v: unknown): v is number {
    return typeof v === "number" && Number.isFinite(v);
}

export function isNumberPair(v: unknown): v is [number, number] {
    return Array.isArray(v) && v.length === 2 && v.every(isFiniteNumber);
}

export interface IWireUriParams {
    readonly uri: string;
}

/** `editor.didOpen` and flush (full content replacement); regular edits travel as deltas. */
export interface IWireDocumentSyncSnapshot {
    readonly uri: string;
    readonly languageId: string;
    /** Monotonic per document — an LSP requirement (`TextDocumentItem.version`). */
    readonly version: number;
    /** LF-normalized. */
    readonly text: string;
    readonly isDirty?: boolean;
    /** 1=LF, 2=CRLF: the text is normalized, so the line ending travels on its own. */
    readonly eol?: 1 | 2;
    readonly encoding?: string;
}

/** Upstream `$acceptDirtyStateChanged` + `$acceptModelEOLChanged`: a save or an EOL change moves no text. */
export interface IWireDocumentStateChanged {
    readonly uri: string;
    /** An EOL change is a new version with no content change. */
    readonly version: number;
    readonly isDirty: boolean;
    readonly eol: 1 | 2;
    readonly encoding?: string;
}

/** `range` is in document coordinates BEFORE this edit. */
export interface IWireDocumentContentChange {
    readonly range: IRange;
    readonly text: string;
}

/**
 * The whole model batch, in application order (descending); `version` is after
 * the batch, as in upstream `$acceptModelChanged`.
 */
export interface IWireDocumentChangedEvent {
    readonly uri: string;
    readonly version: number;
    readonly changes: readonly IWireDocumentContentChange[];
    readonly isDirty?: boolean;
    readonly isUndoing?: boolean;
    readonly isRedoing?: boolean;
}

/** One malformed change drops the whole batch: applied partially, it would corrupt the mirror. */
export function parseWireDocumentChangedEvent(raw: unknown): IWireDocumentChangedEvent | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.uri !== "string" || obj.uri === "") return null;
    if (!isFiniteNumber(obj.version) || !Array.isArray(obj.changes)) return null;
    const changes: IWireDocumentContentChange[] = [];
    for (const item of obj.changes as unknown[]) {
        if (typeof item !== "object" || item === null) return null;
        const change = item as Record<string, unknown>;
        const range = parseRange(change.range);
        if (range === null || typeof change.text !== "string") return null;
        changes.push({ range, text: change.text });
    }
    return {
        uri: obj.uri,
        version: obj.version,
        changes,
        ...(typeof obj.isDirty === "boolean" ? { isDirty: obj.isDirty } : {}),
        ...(obj.isUndoing === true ? { isUndoing: true } : {}),
        ...(obj.isRedoing === true ? { isRedoing: true } : {}),
    };
}

export function parseWireDocumentSyncSnapshot(raw: unknown): IWireDocumentSyncSnapshot | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.uri !== "string" || obj.uri === "") return null;
    if (typeof obj.languageId !== "string") return null;
    if (!isFiniteNumber(obj.version)) return null;
    if (typeof obj.text !== "string") return null;
    return {
        uri: obj.uri,
        languageId: obj.languageId,
        version: obj.version,
        text: obj.text,
        ...(typeof obj.isDirty === "boolean" ? { isDirty: obj.isDirty } : {}),
        ...(obj.eol === 1 || obj.eol === 2 ? { eol: obj.eol } : {}),
        ...(typeof obj.encoding === "string" ? { encoding: obj.encoding } : {}),
    };
}

/** `selections` and `visibleRanges` only on the group's active tab: they seed `visibleTextEditors[i]`. */
export interface IWireTabSnapshot {
    readonly uri: string;
    readonly label: string;
    /** Active within ITS OWN group. */
    readonly isActive: boolean;
    readonly isDirty: boolean;
    /** `unknown` is a tab that is neither text nor diff (Keyboard Shortcuts, extension page). */
    readonly kind: "text" | "diff" | "unknown";
    readonly original?: string;
    readonly modified?: string;
    /**
     * Documents of the model-backed sides are `visibleTextEditors`, like upstream's two
     * diff editors; a snapshot side (git revision) has no document of its own and is left out.
     */
    readonly sideEditors?: readonly string[];
    /** The visible ranges of {@link sideEditors}, in their order; the active tab only. */
    readonly sideVisibleRanges?: readonly (readonly IRange[])[];
    readonly languageId?: string;
    readonly selections?: readonly IWireSelection[];
    /** Seeds `TextEditor.visibleRanges` before `editor.propertiesChanged`: an extension reads them on activation. */
    readonly visibleRanges?: readonly IRange[];
    /** The editor's resolved indentation, detection included; a text tab only. */
    readonly tabSize?: number;
    readonly insertSpaces?: boolean;
}

export interface IWireTabGroupSnapshot {
    readonly groupId: number;
    readonly viewColumn: number;
    readonly isActive: boolean;
    readonly tabs: readonly IWireTabSnapshot[];
}

/**
 * No granular events over the wire: the subprocess diffs the snapshot against the previous
 * one and produces API events itself — state is idempotently recoverable.
 */
export interface IWireEditorLayout {
    readonly groups: readonly IWireTabGroupSnapshot[];
}

export function parseWireEditorLayout(raw: unknown): IWireEditorLayout | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.groups)) return null;
    const groups: IWireTabGroupSnapshot[] = [];
    for (const rawGroup of obj.groups as unknown[]) {
        if (typeof rawGroup !== "object" || rawGroup === null) return null;
        const g = rawGroup as Record<string, unknown>;
        if (!isFiniteNumber(g.groupId) || !isFiniteNumber(g.viewColumn)) return null;
        if (typeof g.isActive !== "boolean" || !Array.isArray(g.tabs)) return null;
        const tabs: IWireTabSnapshot[] = [];
        for (const rawTab of g.tabs as unknown[]) {
            if (typeof rawTab !== "object" || rawTab === null) return null;
            const t = rawTab as Record<string, unknown>;
            if (typeof t.uri !== "string" || t.uri === "") return null;
            if (typeof t.label !== "string") return null;
            if (typeof t.isActive !== "boolean" || typeof t.isDirty !== "boolean") return null;
            if (t.kind !== "text" && t.kind !== "diff" && t.kind !== "unknown") return null;
            const sideEditors = parseWireStringArray(t.sideEditors);
            const sideVisibleRanges = parseWireSideVisibleRanges(t.sideVisibleRanges);
            const visibleRanges = parseWireVisibleRanges(t.visibleRanges);
            tabs.push({
                uri: t.uri,
                label: t.label,
                isActive: t.isActive,
                isDirty: t.isDirty,
                kind: t.kind,
                ...(typeof t.original === "string" ? { original: t.original } : {}),
                ...(typeof t.modified === "string" ? { modified: t.modified } : {}),
                ...(sideEditors !== undefined ? { sideEditors } : {}),
                ...(sideVisibleRanges !== undefined ? { sideVisibleRanges } : {}),
                ...(typeof t.languageId === "string" ? { languageId: t.languageId } : {}),
                ...(Array.isArray(t.selections) ? { selections: parseWireSelections(t.selections) } : {}),
                ...(visibleRanges !== undefined ? { visibleRanges } : {}),
                ...(isFiniteNumber(t.tabSize) ? { tabSize: t.tabSize } : {}),
                ...(typeof t.insertSpaces === "boolean" ? { insertSpaces: t.insertSpaces } : {}),
            });
        }
        groups.push({ groupId: g.groupId, viewColumn: g.viewColumn, isActive: g.isActive, tabs });
    }
    return { groups };
}

export interface IWireShowTextDocumentParams {
    readonly uri: string;
    /** `vscode.ViewColumn`: -1 Active (default), -2 Beside, 1..9. */
    readonly viewColumn?: number;
    readonly preserveFocus?: boolean;
    readonly selection?: IWireSelection;
}

/** Upstream `$tryOpenDocument(uri, { encoding })`: a file document without a tab. */
export interface IWireOpenTextDocumentParams {
    readonly uri: string;
    /** Rereads the file in it; unvalidated, the host turns a name iconv does not know into utf-8. */
    readonly encoding?: string;
}

/** Upstream `$tryCreateDocument`: an untitled document without a tab; the reply is {@link IWireUriParams}. */
export interface IWireCreateUntitledParams {
    /** `openTextDocument(untitled:…)`; without it the host picks the next `Untitled-N`. */
    readonly uri?: string;
    readonly content?: string;
    readonly language?: string;
    readonly encoding?: string;
}

export interface IWireShowTextDocumentResult {
    readonly uri: string;
    readonly groupId: number;
    readonly viewColumn: number;
}

export interface IWireCloseTabsParams {
    readonly tabs: readonly { readonly groupId: number; readonly uri: string }[];
}

export interface IWireCloseGroupsParams {
    readonly groupIds: readonly number[];
}

/** `vscode.Uri` arrives as the components of its `toJSON()` (`{$mid: 1, scheme, …}`); a string is accepted too. */
export function reviveWireUri(raw: unknown): Uri | null {
    if (typeof raw === "string" && raw !== "") return Uri.parse(raw);
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.scheme !== "string" || obj.scheme === "") return null;
    return Uri.from({
        scheme: obj.scheme,
        ...(typeof obj.authority === "string" ? { authority: obj.authority } : {}),
        ...(typeof obj.path === "string" ? { path: obj.path } : {}),
        ...(typeof obj.query === "string" ? { query: obj.query } : {}),
        ...(typeof obj.fragment === "string" ? { fragment: obj.fragment } : {}),
    });
}

/**
 * Text is not sent: the subprocess takes it from its own mirror of the same version.
 * Resources on the wire (here and throughout this file) are `uri.toString()`. The receiver reads params as {@link Received}.
 */
export interface IWireDocumentParams {
    readonly uri: string;
    readonly languageId: string;
    readonly version: number;
}

/** 0-based position. */
export interface IWirePositionParams extends IWireDocumentParams {
    readonly line: number;
    readonly character: number;
}

export interface IWireProviderHandle {
    readonly handle: number;
}

/** The reply is an array aligned with `handles`. */
export interface IWireProviderHandles {
    readonly handles: readonly number[];
}

/**
 * From the receiver's side only `uri` and `K` are required: the receiver's defaults
 * handle a field that did not arrive, they are not decoration.
 */
export type Received<T extends IWireDocumentParams, K extends keyof T = never> = Pick<T, "uri" | K> & Partial<T>;

export interface IWireCompletionParams extends IWirePositionParams, IWireProviderHandles {
    /** What triggered the request; defaults to `Invoke`. */
    readonly triggerKind?: CompletionTriggerKind;
    readonly triggerCharacter?: string;
}

export interface IWireInlineCompletionParams extends IWirePositionParams, IWireProviderHandles {
    /** `InlineCompletionTriggerKind`: 0 = Invoke, 1 = Automatic. */
    readonly triggerKind: number;
    readonly selectedSuggestionInfo?: ISelectedSuggestionInfo;
}

/** Answer and command within it; the command itself stays in the subprocess. */
export type WireInlineCompletionCommandId = readonly [cacheId: number, index: number];

export interface IWireInlineCompletionItem extends Omit<ICoreInlineCompletionItem, "command"> {
    readonly commandId?: WireInlineCompletionCommandId;
}

/** `start`/`end` are 0-based lines; the core ignores `kind` for now. */
export interface WireFoldingRange {
    readonly start: number;
    readonly end: number;
    readonly kind?: number;
}

export type IWireFoldingParams = IWireDocumentParams & IWireProviderHandles;

export type IWireDocumentSymbolParams = IWireDocumentParams & IWireProviderHandle;

/** No selector: a workspace symbol provider has no document to score against. */
export interface IWireWorkspaceSymbolProviderRegistration {
    readonly handle: number;
    readonly supportsResolve: boolean;
}

export interface IWireWorkspaceSymbolsParams extends IWireProviderHandle {
    readonly query: string;
}

/** `id` is the index in the provider's answer, the address of the original on resolve. */
export interface IWireWorkspaceSymbol extends ICoreWorkspaceSymbol {
    readonly id: number;
}

export interface IWireWorkspaceSymbols {
    readonly cacheId: number;
    readonly symbols: readonly IWireWorkspaceSymbol[];
}

export interface IWireResolveWorkspaceSymbolParams extends IWireProviderHandle {
    readonly cacheId: number;
    readonly id: number;
}

export interface IWireResolvedWorkspaceSymbol {
    readonly location: ICoreWorkspaceSymbolLocation;
}

/** Sent as registration metadata — the core styles tokens without RPC. */
export interface IWireSemanticTokensLegend {
    readonly tokenTypes: readonly string[];
    readonly tokenModifiers: readonly string[];
}

/** `previousResultId` 0 means no previous result; otherwise the subprocess replies with a delta. */
export interface IWireDocumentSemanticTokensParams extends IWireDocumentParams, IWireProviderHandle {
    readonly previousResultId: number;
}

export interface IWireRangeSemanticTokensParams extends IWireDocumentParams, IWireProviderHandle {
    readonly range: IRange;
}

/** An edit of the previous result: indices are into the `data` array (5 numbers per token), not into tokens. */
export interface IWireSemanticTokensEdit {
    readonly start: number;
    readonly deleteCount: number;
    readonly data?: readonly number[];
}

/**
 * Upstream `SemanticTokensDto`, but as JSON. `id` is 0 for a range provider (it has no
 * deltas); `data` is quintuples of deltaLine, deltaStartChar, length, tokenType, tokenModifiers.
 */
export type WireSemanticTokensResult =
    | { readonly id: number; readonly type: "full"; readonly data: readonly number[] }
    | { readonly id: number; readonly type: "delta"; readonly deltas: readonly IWireSemanticTokensEdit[] };

/** Upstream `$releaseDocumentSemanticTokens`. */
export interface IWireReleaseSemanticTokens extends IWireProviderHandle {
    readonly resultId: number;
}

/** The reply is `IRange[][]` per `positions`, with the `parent` chain unrolled from inside out. */
export interface IWireSelectionRangeParams extends IWireDocumentParams, IWireProviderHandle {
    readonly positions: readonly IPosition[];
}

/** Upstream `$provideDocumentHighlights`: the reply is `null` when the provider declined. */
export interface IWireDocumentHighlightParams extends IWireDocumentParams, IWireProviderHandle {
    readonly line: number;
    readonly character: number;
}

export interface IWireDocumentHighlight {
    readonly range: IRange;
    /** `DocumentHighlightKind`; absent when the extension gave a plain object without one. */
    readonly kind?: number;
}

/** Upstream `$provideEvaluatableExpression`: the reply is `null` when the provider has nothing at the position. */
export interface IWireEvaluatableExpressionParams extends IWireDocumentParams, IWireProviderHandle {
    readonly line: number;
    readonly character: number;
}

export interface IWireEvaluatableExpression {
    readonly range: IRange;
    readonly expression?: string;
}

/** Upstream `$provideLinkedEditingRanges`: the reply is `null` when the provider declined. */
export interface IWireLinkedEditingRangeParams extends IWireDocumentParams, IWireProviderHandle {
    readonly line: number;
    readonly character: number;
}

export interface IWireLinkedEditingRanges {
    readonly ranges: IRange[];
    /** `RegExp.source`. */
    readonly wordPattern?: string;
    /** `RegExp.flags`: `/x/i` must not lose its `i` on the way to the core. */
    readonly wordPatternFlags?: string;
}

export type IWireDocumentLinksParams = IWireDocumentParams & IWireProviderHandle;

export interface IWireDocumentLink {
    /** Index in the list; with `cacheId` it finds the provider's own object for `resolveDocumentLink`. */
    readonly id: number;
    readonly range: IRange;
    readonly target?: string;
    readonly tooltip?: string;
}

/** Upstream `_executeLinkProvider`'s answer: what the core found, `target` as the provider or resolve gave it. */
export type IWireExecutedDocumentLink = Omit<IWireDocumentLink, "id">;

export interface IWireDocumentLinkList {
    readonly cacheId: number;
    readonly links: readonly IWireDocumentLink[];
}

export interface IWireResolveDocumentLinkParams extends IWireProviderHandle {
    readonly cacheId: number;
    readonly id: number;
}

/** Upstream `$provideDocumentColors`: the reply is `null` when the provider gave no colors. */
export type IWireDocumentColorParams = IWireDocumentParams & IWireProviderHandle;

/** Upstream `$provideInlineValues`: the reply is `null` when the provider gave no array. */
export interface IWireInlineValuesParams extends IWireDocumentParams, IWireProviderHandle {
    readonly viewPort: IRange;
    readonly context: IInlineValueContext;
}

/** Upstream `$provideInlayHints`: the reply is `null` when the provider gave no hints. */
export interface IWireInlayHintsParams extends IWireDocumentParams, IWireProviderHandle {
    readonly range: IRange;
}

export interface IWireInlayHintLabelPart {
    readonly value: string;
    readonly tooltip?: string | IWireMarkdownString;
    readonly location?: { readonly uri: string; readonly range: IRange };
    readonly command?: IWireCodeLensCommand;
}

/** Upstream `$resolveInlayHint`'s reply, only the fields the host merges into the hint. */
export interface IWireInlayHintDetails {
    readonly label: string | readonly IWireInlayHintLabelPart[];
    readonly tooltip?: string | IWireMarkdownString;
    readonly textEdits?: readonly IWireEditorEdit[];
}

/** Upstream `IInlayHintDto`. */
export interface IWireInlayHint extends IWireInlayHintDetails {
    readonly cacheId: WireInlayHintCacheId;
    readonly position: IPosition;
    readonly kind?: 1 | 2;
    readonly paddingLeft?: boolean;
    readonly paddingRight?: boolean;
}

/** Upstream `IInlayHintsDto`. */
export interface IWireInlayHintList {
    /** The session, released by `languages.releaseInlayHints`. */
    readonly cacheId: number;
    readonly hints: readonly IWireInlayHint[];
}

/** Upstream `$provideCodeLenses`: the reply is `null` when the provider gave no lenses. */
export type IWireCodeLensParams = IWireDocumentParams & IWireProviderHandle;

/** The session of the answer and the index of the lens in what the provider returned. */
export type WireCodeLensCacheId = readonly [number, number];

/** The session of the answer and the index of the hint in what the provider returned. */
export type WireInlayHintCacheId = WireCodeLensCacheId;

/** Upstream `ICommandDto` without `arguments`: they stay in the subprocess, the command runs by the address of its owner. */
export interface IWireCodeLensCommand {
    /** Empty: a plain label, as upstream. */
    readonly id: string;
    readonly title: string;
    readonly tooltip?: string;
}

export interface IWireCodeLens {
    readonly cacheId: WireCodeLensCacheId;
    readonly range: IRange;
    readonly command?: IWireCodeLensCommand;
}

export interface IWireCodeLensList {
    /** The session, released by `languages.releaseCodeLenses`. */
    readonly cacheId: number;
    readonly lenses: readonly IWireCodeLens[];
}

/** One lens of a session, for its resolve and for running its command. */
export interface IWireCodeLensAddress extends IWireProviderHandle {
    readonly cacheId: WireCodeLensCacheId;
}

export interface IWireReleaseCodeLenses extends IWireProviderHandle {
    readonly cacheId: number;
}

/** One hint of a session, for its resolve. */
export type IWireInlayHintAddress = IWireCodeLensAddress;

/** One label part of a hint, for running its command. */
export interface IWireInlayHintPartAddress extends IWireInlayHintAddress {
    /** The index in the label as it crossed the wire: empty parts do not count. */
    readonly part: number;
}

export type IWireReleaseInlayHints = IWireReleaseCodeLenses;

export type IWireDefinitionParams = IWirePositionParams & IWireProviderHandle;

/** Upstream `$prepareCallHierarchy`: the reply is `null` when the provider found nothing at the position. */
export type IWirePrepareCallHierarchyParams = IWirePositionParams & IWireProviderHandle;

/** Upstream `$provideCallHierarchyIncomingCalls`/`OutgoingCalls`: the original item stays in the subprocess. */
export interface IWireCallHierarchyCallsParams extends IWireProviderHandle {
    readonly sessionId: number;
    readonly itemId: number;
}

/** Upstream `$releaseCallHierarchy`. */
export interface IWireReleaseCallHierarchy extends IWireProviderHandle {
    readonly sessionId: number;
}

/** Upstream `$prepareTypeHierarchy`: the reply is `null` when the provider found nothing at the position. */
export type IWirePrepareTypeHierarchyParams = IWirePositionParams & IWireProviderHandle;

/** Upstream `$provideTypeHierarchySupertypes`/`Subtypes`: the original item stays in the subprocess. */
export type IWireTypeHierarchyParams = IWireCallHierarchyCallsParams;

/** Upstream `$releaseTypeHierarchy`. */
export type IWireReleaseTypeHierarchy = IWireReleaseCallHierarchy;

export type IWireHoverParams = IWirePositionParams & IWireProviderHandle;

/** Counterpart of upstream `$registerXxxProvider(handle, selector)` + `$unregister(handle)`. */
export const WIRE_LANGUAGE_FEATURE_KINDS = [
    "hover",
    "definition",
    "implementation",
    "typeDefinition",
    "declaration",
    "references",
    "signatureHelp",
    "completion",
    "formatting",
    "rangeFormatting",
    "onTypeFormatting",
    "codeActions",
    "folding",
    "documentSymbol",
    "inlineCompletions",
    "rename",
    "selectionRange",
    "callHierarchy",
    "typeHierarchy",
    "documentHighlight",
    "linkedEditingRange",
    "evaluatableExpression",
    "color",
    "documentLink",
    "inlayHints",
    "inlineValues",
    "codeLens",
    "semanticTokens",
    "rangeSemanticTokens",
    "documentPasteEdit",
] as const;
export type WireLanguageFeatureKind = (typeof WIRE_LANGUAGE_FEATURE_KINDS)[number];

/** The subprocess expands a string selector to `{ language }` and a `RelativePattern` to `{ base: fsPath, pattern }`. */
export interface IWireLanguageFilter {
    readonly language?: string;
    readonly scheme?: string;
    readonly pattern?: string | { readonly base: string; readonly pattern: string };
    readonly notebookType?: string;
    readonly exclusive?: boolean;
}

/** Sent with the registration: the core reads them from matching providers without RPC. */
export interface IWireLanguageProviderMetadata {
    readonly triggerCharacters?: readonly string[];
    /** Characters that re-request the hint while it is shown (signature help). */
    readonly retriggerCharacters?: readonly string[];
    /** The provider has `resolveDocumentLink`, `resolveInlayHint` or `resolveDocumentPasteEdit`. */
    readonly hasResolve?: boolean;
    /** The core skips a provider whose kinds do not intersect the requested `only`. */
    readonly providedCodeActionKinds?: readonly string[];
    readonly legend?: IWireSemanticTokensLegend;
    /** The event arrives as a `languages.didChangeSemanticTokens` notification. */
    readonly hasOnDidChange?: boolean;
    /** Present when the provider has `prepareDocumentPaste`: what it may add on copy. */
    readonly copyMimeTypes?: readonly string[];
    /** The core asks about a paste only when it brings one of these. */
    readonly pasteMimeTypes?: readonly string[];
    /** "Paste As..." with a kind skips a provider without a kind within it. */
    readonly providedPasteEditKinds?: readonly string[];
    /** Upstream `supportRanges`: the range formatter has `provideDocumentRangesFormattingEdits`. */
    readonly supportRanges?: boolean;
}

export interface IWireLanguageProviderRegistration extends IWireLanguageProviderMetadata {
    /** The registering extension: `editor.defaultFormatter` names it. */
    readonly extensionId?: string;
    readonly handle: number;
    readonly kind: WireLanguageFeatureKind;
    readonly selector: readonly IWireLanguageFilter[];
}

/** `vscode.LanguageStatusSeverity`: 0 Information, 1 Warning, 2 Error. */
export type WireLanguageStatusSeverity = 0 | 1 | 2;

/**
 * Full-state upsert on creation and on every change of a `vscode.LanguageStatusItem`, like upstream's
 * `$setLanguageStatus`; removed by `languages.statusItem.dispose` with the same `handle`.
 */
export interface IWireLanguageStatusItem {
    readonly handle: number;
    /** `<extension id>/<item id>`, as upstream's `fullyQualifiedId`. */
    readonly id: string;
    /** The owning extension's id: the second sort key after severity. */
    readonly source: string;
    readonly selector: readonly IWireLanguageFilter[];
    readonly name?: string;
    /** With `$(name)` icon markup. */
    readonly text: string;
    readonly detail?: string;
    readonly severity: WireLanguageStatusSeverity;
    readonly busy: boolean;
    readonly command?: IWireLanguageStatusCommand;
}

export interface IWireLanguageStatusCommand {
    readonly command: string;
    readonly title: string;
    readonly arguments?: readonly unknown[];
}

/** A layer over `language-configuration.json`; removed via `languages.unsetLanguageConfiguration` with the same `handle`. */
export interface IWireLanguageConfiguration {
    readonly handle: number;
    readonly languageId: string;
    /** Only the sections the core can apply, in file format (`notIn` as strings). */
    readonly configuration: ILanguageConfiguration;
}

/** Upstream `ILanguageWordDefinitionDto`: `RegExp.source` and `RegExp.flags`. */
export interface IWireWordDefinition {
    readonly languageId: string;
    readonly pattern: string;
    readonly flags: string;
}

export interface IWireLanguageProviderUnregistration {
    readonly handle: number;
}

export interface IWireReferenceParams extends IWirePositionParams, IWireProviderHandle {
    readonly includeDeclaration: boolean;
}

/** `activeSignatureHelp` is what is shown now: the server uses it to keep the selected overload. */
export interface IWireSignatureHelpParams extends IWirePositionParams, IWireProviderHandle {
    readonly triggerKind: SignatureHelpTriggerKind;
    readonly triggerCharacter?: string;
    readonly isRetrigger: boolean;
    readonly activeSignatureHelp?: ICoreSignatureHelp;
}

/**
 * With `range` — a range provider (Format Selection); with `ranges` — its `provideDocumentRangesFormattingEdits`;
 * with neither — a document provider.
 */
export interface IWireFormattingParams extends IWireDocumentParams {
    readonly handle: number;
    readonly tabSize?: number;
    readonly insertSpaces?: boolean;
    readonly range?: IRange;
    readonly ranges?: readonly IRange[];
}

export interface IWireOnTypeFormattingParams extends IWireDocumentParams, IWireProviderHandle {
    readonly line: number;
    readonly character: number;
    readonly ch: string;
    readonly tabSize: number;
    readonly insertSpaces: boolean;
}

/**
 * Context diagnostics are not sent: the subprocess collects them from its own
 * DiagnosticCollections so the provider gets the same objects the server published.
 */
export interface IWireCodeActionParams extends IWireDocumentParams, IWireProviderHandle {
    readonly range: IRange;
    readonly only?: string;
}

/** The edits stay in the subprocess cache. */
export interface WireCodeAction {
    /** `"<cacheId>.<index>"` for `languages.applyCodeAction`. */
    readonly id: string;
    readonly title: string;
    readonly kind?: string;
    readonly isPreferred?: boolean;
    /** The action is shown but cannot be applied. */
    readonly disabled?: string;
}

export interface IWireDocumentPasteParams extends IWireDocumentParams, IWireProviderHandle {
    readonly ranges: readonly IRange[];
}

export interface IWireDocumentPasteEditsParams extends IWireDocumentPasteParams {
    readonly dataTransfer: DataTransferEntries;
    readonly triggerKind: DocumentPasteTriggerKind;
    readonly only?: string;
}

/** Upstream `IPasteEditDto`: the original stays in the subprocess until `languages.releaseDocumentPasteEdits`. */
export interface IWireDocumentPasteEdit extends IWireDocumentPasteEditContent {
    readonly index: number;
    /** Absent: the core names the extension instead. */
    readonly title?: string;
    readonly kind: string;
    readonly yieldTo: readonly string[];
}

export interface IWireDocumentPasteEditContent {
    readonly insertText: string | { readonly snippet: string };
    readonly additionalEdit?: readonly IWireWorkspaceEditOp[];
}

export interface IWireDocumentPasteEditList {
    readonly cacheId: number;
    readonly edits: readonly IWireDocumentPasteEdit[];
}

export interface IWireDocumentPasteEditAddress extends IWireProviderHandle {
    /** `[list, index in it]`. */
    readonly cacheId: readonly [number, number];
}

export interface IWireReleaseDocumentPasteEdits extends IWireProviderHandle {
    readonly cacheId: number;
}

export type IWirePrepareRenameParams = IWirePositionParams & IWireProviderHandle;

export interface IWireRenameParams extends IWirePositionParams, IWireProviderHandle {
    readonly newName: string;
}

/** Both fields absent — the provider has nothing to say. */
export interface WireRenamePrepare {
    readonly placeholder?: string;
    readonly rejectReason?: string;
}

export interface WireRenameResult {
    readonly applied: boolean;
    readonly error?: string;
}

/** `vscode.ProgressLocation` or `{ viewId }`; upstream sends the same over `$startProgress`. */
export type WireProgressLocation = "window" | "notification" | "sourceControl" | { readonly viewId: string };

export interface IWireProgressStart {
    readonly handle: number;
    readonly title: string;
    readonly location: WireProgressLocation;
    /** Upstream `ProgressOptions.cancellable`: the UI offers Cancel, which comes back as `window.progress.cancel`. */
    readonly cancellable: boolean;
}

/** Host → subprocess: the user pressed Cancel (upstream `$acceptProgressCanceled`). */
export interface IWireProgressCancel {
    readonly handle: number;
}

export interface IWireProgressReport {
    readonly handle: number;
    readonly message?: string;
    /** Percent; the consumer accumulates them, clamped to 0–100. */
    readonly increment?: number;
}

export interface IWireProgressEnd {
    readonly handle: number;
}

/**
 * Full-state upsert on `show()` and on every change to a SHOWN item;
 * an item created but never shown does not appear on the wire.
 */
export interface IWireStatusBarItem {
    readonly handle: number;
    /** The host adds its own prefix so an extension item cannot collide with a built-in segment. */
    readonly id: string;
    readonly alignment: "left" | "right";
    /** Higher goes further left; `undefined` goes right of all prioritized items, as in VS Code. */
    readonly priority?: number;
    /** With `$(name)` icon markup. */
    readonly text: string;
    /** Without it the item is not listed in the status bar visibility menu. */
    readonly name?: string;
    readonly command?: string;
    readonly arguments?: readonly unknown[];
    /** `StatusBarItem.color`: a CSS string or a theme color id. */
    readonly color?: SerializedColor;
    /** `StatusBarItem.backgroundColor`: only `statusBarItem.errorBackground` or `statusBarItem.warningBackground`. */
    readonly backgroundColor?: SerializedColor;
    /** `StatusBarItem.tooltip`; absent is no tooltip. */
    readonly tooltip?: string | IWireMarkdownString;
}

/** `vscode.MarkdownString` as upstream's `MarkdownString.from` sends it, without `baseUri`/`supportHtml`: nothing reads them. */
export interface IWireMarkdownString {
    readonly value: string;
    readonly isTrusted?: boolean | { readonly enabledCommands: readonly string[] };
    readonly supportThemeIcons?: boolean;
}

/** Also sent for `hide()`. */
export interface IWireStatusBarItemDispose {
    readonly handle: number;
}

export type WireOutputLevel = "trace" | "debug" | "info" | "warn" | "error";

export interface IWireOutputRegisterLog {
    readonly channel: string;
    readonly label: string;
}

export interface IWireOutputAppend {
    readonly channel: string;
    /** The channel registers lazily, on its first line. */
    readonly label: string;
    readonly level: WireOutputLevel;
    readonly value: string;
}

/** A plain channel's text, as written: no time, no level, no newline added (upstream `OutputChannel.append`). */
export interface IWireOutputWrite {
    readonly channel: string;
    /** The channel registers lazily, on its first text. */
    readonly label: string;
    /** The channel's grammar: `createOutputChannel(name, languageId)`, otherwise upstream's plain `Log`. */
    readonly languageId: string;
    readonly value: string;
}

export interface IWireOutputShow {
    readonly channel: string;
    /** `show` may arrive before the first line; the channel registers lazily. */
    readonly label: string;
    /** A plain channel's, as in {@link IWireOutputWrite}; a log channel sends none. */
    readonly languageId?: string;
}

/** `clear` and `hide`: a channel without a line yet has nothing to clear or show, so no label. */
export interface IWireOutputChannel {
    readonly channel: string;
}

// The host mints the `id` of every terminal instance, the subprocess mints `extHostId` for
// its own (upstream `extHostTerminalId`); until `terminal.opened` arrives, the subprocess
// addresses its terminal by `extHostId`.

export type IWireTerminalRef = { readonly id: number } | { readonly extHostId: number };

export interface IWireTerminalCreate {
    readonly extHostId: number;
    /**
     * The extension owns the process (`ExtensionTerminalOptions.pty`): the host holds
     * only the emulator, bytes travel via `terminal.pty.*`, shell options are not sent.
     */
    readonly pty?: true;
    readonly name?: string;
    readonly shellPath?: string;
    /** A string is a Windows command line, passed on as is; the launch fails with it elsewhere. */
    readonly shellArgs?: readonly string[] | string;
    readonly cwd?: string;
    /** `null` removes the variable from the shell environment (`TerminalOptions.env` semantics). */
    readonly env?: Readonly<Record<string, string | null>>;
    readonly strictEnv?: boolean;
    readonly hideFromUser?: boolean;
    readonly message?: string;
    readonly icon?: IWireThemeIcon;
    /** `ThemeColor` id; wins over the icon's own. */
    readonly color?: string;
    /** Absent means `terminal.integrated.defaultLocation`. */
    readonly location?: IWireTerminalLocation;
    /** `TerminalOptions.shellIntegrationNonce`: shell integration sequences carrying it are trusted. */
    readonly shellIntegrationNonce?: string;
}

/**
 * Upstream `_serializeParentTerminal`: 1 = panel, 2 = editor area (`vscode.TerminalLocation`);
 * `viewColumn` is a `vscode.ViewColumn`.
 */
export type IWireTerminalLocation =
    | 1
    | 2
    | { readonly viewColumn: number; readonly preserveFocus?: true }
    | { readonly parentTerminal: IWireTerminalRef };

export interface IWireTerminalShow {
    readonly terminal: IWireTerminalRef;
    readonly preserveFocus: boolean;
}

export interface IWireTerminalTarget {
    readonly terminal: IWireTerminalRef;
}

/** The host normalizes Enter. */
export interface IWireTerminalSendText {
    readonly terminal: IWireTerminalRef;
    readonly text: string;
    readonly shouldExecute: boolean;
}

/** `creationOptions` of a terminal the subprocess did not create. */
export interface IWireTerminalLaunch {
    readonly name?: string;
    readonly shellPath?: string;
    readonly shellArgs?: readonly string[] | string;
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string | null>>;
    readonly hideFromUser?: boolean;
}

/**
 * `extHostId` only for this subprocess's terminals; `pid` only for a real shell. `shellType` — upstream's
 * `TerminalShellType` guessed from the shell executable (`terminal.state.shell`); absent when unknown.
 * `isInteractedWith` — only `true`: input reached it before this subprocess learned of it (snapshot).
 */
export interface IWireTerminalOpened {
    readonly id: number;
    readonly extHostId?: number;
    readonly name: string;
    readonly pid?: number;
    readonly shellType?: string;
    readonly isInteractedWith?: true;
    readonly launch: IWireTerminalLaunch;
}

/** Upstream `$acceptTerminalInteraction`: the first input (keys or `sendText`) into the instance. */
export interface IWireTerminalInteraction {
    readonly id: number;
}

/** Upstream `$acceptTerminalTitleChange`: the instance was renamed (a pty's `onDidChangeName`, a task rerun). */
export interface IWireTerminalTitleChanged {
    readonly id: number;
    readonly name: string;
}

/**
 * Upstream `$shellIntegrationChange`: shell integration came alive in the instance (its first command sequence).
 * `supportsExecuteCommand` — not a task terminal.
 */
export interface IWireTerminalShellIntegration {
    readonly id: number;
    readonly supportsExecuteCommand: boolean;
}

/** Upstream `$cwdChange`: the cwd the shell reported; an empty one is "unknown". */
export interface IWireTerminalShellIntegrationCwd {
    readonly id: number;
    readonly cwd: string;
}

/** Upstream `$shellEnvChange`: the environment the shell reported, whole. */
export interface IWireTerminalShellIntegrationEnv {
    readonly id: number;
    readonly env: Readonly<Record<string, string>>;
    readonly isTrusted: boolean;
}

/** `vscode.TerminalShellExecutionCommandLine`; `confidence` is the `TerminalShellExecutionCommandLineConfidence` number. */
export interface IWireTerminalCommandLine {
    readonly value: string;
    readonly confidence: 0 | 1 | 2;
    readonly isTrusted: boolean;
}

/** Upstream `$shellExecutionStart`: the shell started a command (`C`). */
export interface IWireTerminalShellExecutionStart {
    readonly id: number;
    readonly supportsExecuteCommand: boolean;
    readonly commandLine: IWireTerminalCommandLine;
    readonly cwd?: string;
}

/** Upstream `$shellExecutionData`: raw output of the running command, batched. */
export interface IWireTerminalShellExecutionData {
    readonly id: number;
    readonly data: string;
}

/** Upstream `$shellExecutionEnd`: the command finished (`D`); no code — the shell reported none. */
export interface IWireTerminalShellExecutionEnd {
    readonly id: number;
    readonly commandLine: IWireTerminalCommandLine;
    readonly exitCode?: number;
}

/** Upstream `$executeCommand`: `TerminalShellIntegration.executeCommand` runs the line in the instance. */
export interface IWireTerminalExecuteCommand {
    readonly id: number;
    readonly commandLine: string;
}

/** Upstream `$sendProcessProperty(Title)`: the pty's `onDidChangeName` renames its terminal. */
export interface IWireTerminalPtyName {
    readonly terminal: IWireTerminalRef;
    readonly name: string;
}

/** Upstream `$sendProcessProperty(OverrideDimensions)`: the grid the pty asks for; 0 leaves the axis at its real size. */
export interface IWireTerminalPtyOverrideDimensions {
    readonly terminal: IWireTerminalRef;
    readonly cols: number;
    readonly rows: number;
}

/**
 * Upstream `$registerProfileProvider`: `id` is the `contributes.terminal.profiles` id, unique across extensions
 * (the subprocess refuses a second provider), so it alone addresses the provider.
 */
export interface IWireTerminalProfileProvider {
    readonly id: string;
}

/**
 * Upstream `$createContributedProfileTerminal`; `location` overrides the profile's own, as upstream's internal options,
 * while `cwd` only fills in for a shell profile without one.
 */
export interface IWireCreateContributedProfileTerminal {
    readonly id: string;
    readonly location: 1 | 2;
    readonly cwd?: string;
}

/** Upstream `$provideLinks`: the host asks the extensions for the links of a terminal's wrapped line. */
export interface IWireTerminalProvideLinks {
    /** The host id of the terminal instance. */
    readonly id: number;
    readonly line: string;
}

/** Upstream `ITerminalLinkDto`: `id` addresses the provider's link object until the next request for the terminal. */
export interface IWireTerminalLink {
    readonly id: number;
    readonly startIndex: number;
    readonly length: number;
    /** The link's `tooltip`. */
    readonly label?: string;
}

/** Upstream `$activateLink`: Ctrl+click on a link the last `terminal.provideLinks` of the terminal returned. */
export interface IWireTerminalActivateLink {
    readonly id: number;
    readonly linkId: number;
}

export interface IWireTerminalPtyData {
    readonly terminal: IWireTerminalRef;
    readonly data: string;
}

export interface IWireTerminalPtyExit {
    readonly terminal: IWireTerminalRef;
    readonly code?: number | undefined;
}

/** `terminal.pty.start`: the emulator is attached, time to call `pty.open`; `terminal.pty.resize`: `pty.setDimensions`. */
export interface IWireTerminalPtyDimensions {
    readonly id: number;
    readonly cols: number;
    readonly rows: number;
}

export interface IWireTerminalPtyInput {
    readonly id: number;
    readonly data: string;
}

export type WireTerminalExitReason = "unknown" | "shutdown" | "process" | "user" | "extension";

export interface IWireTerminalClosed {
    readonly id: number;
    readonly code?: number;
    readonly reason: WireTerminalExitReason;
}

export interface IWireTerminalActive {
    readonly id: number | null;
}

export function parseWireStringRecord(raw: unknown): Record<string, string | null> | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const out: Record<string, string | null> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value === "string" || value === null) out[key] = value;
    }
    return out;
}

export function parseWireStringArray(raw: unknown): string[] | undefined {
    return Array.isArray(raw) ? raw.filter((a): a is string => typeof a === "string") : undefined;
}

export function parseWireShellArgs(raw: unknown): string[] | string | undefined {
    return typeof raw === "string" ? raw : parseWireStringArray(raw);
}

/** `severity` is `vscode.DiagnosticSeverity` (0=Error…3=Hint); the sink's consumer maps it to `MarkerSeverity`. */
export interface WireMarker {
    readonly severity: number;
    readonly range: IRange;
    readonly message: string;
    readonly code?: string;
    readonly source?: string;
}

export interface IWireDiagnosticsPublish {
    readonly owner: string;
    readonly resource: string;
    readonly markers: readonly WireMarker[];
}

/** Markers not from the subprocess's collections (settings, tasks): a full replacement set; empty means none remain. */
export interface IWireForeignMarkers {
    readonly resource: string;
    readonly markers: readonly WireMarker[];
}

/** Upstream `$acceptMarkersChange`. */
export interface IWireMarkersChanged {
    readonly entries: readonly IWireForeignMarkers[];
}

/** 0-based; anchor is the selection anchor, active is the cursor. */
export interface IWireSelection {
    readonly anchorLine: number;
    readonly anchorCharacter: number;
    readonly activeLine: number;
    readonly activeCharacter: number;
}

export type IWireEditorEdit = ITextEdit;

export interface IWireApplyEditParams {
    readonly uri: string;
    readonly edits: readonly IWireEditorEdit[];
    /** Upstream `documentVersionId`: an edit built on another version of the document is refused. */
    readonly version?: number;
    readonly setEndOfLine?: 1 | 2;
    readonly undoStopBefore?: boolean;
    readonly undoStopAfter?: boolean;
}

/**
 * Upstream `$tryInsertSnippet`: the core parses the template and makes an edit per range; the text and the first
 * caret land in one call, so a key typed right after it reaches the moved caret.
 */
export interface IWireInsertSnippetParams {
    readonly uri: string;
    /** A `TextEditor` is addressed by the group + document pair. */
    readonly groupId: number;
    /** The template was built against this text; another version is refused. */
    readonly version: number;
    readonly template: string;
    readonly ranges: readonly IRange[];
    readonly undoStopBefore?: boolean;
    readonly undoStopAfter?: boolean;
    readonly keepWhitespace?: boolean;
}

export interface IWireSetSelectionParams {
    readonly uri: string;
    readonly selections: readonly IWireSelection[];
    /** A `TextEditor` is addressed by the group + document pair. */
    readonly groupId: number;
}

/** A normalized `TextEditor.options` patch; `indentSize` is an alias of `tabSize`. */
export interface IWireSetEditorOptionsParams {
    /** An assigned `indentSize` arrives here: Diode's indent size is its tab size. */
    readonly tabSize?: number;
    readonly insertSpaces?: boolean;
    /** `vscode.TextEditorCursorStyle`, 1..6. */
    readonly cursorStyle?: number;
    readonly uri: string;
    readonly groupId: number;
}

export function parseWireSelection(raw: unknown): IWireSelection | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    if (
        !isFiniteNumber(r.anchorLine) ||
        !isFiniteNumber(r.anchorCharacter) ||
        !isFiniteNumber(r.activeLine) ||
        !isFiniteNumber(r.activeCharacter)
    ) {
        return null;
    }
    return {
        anchorLine: r.anchorLine,
        anchorCharacter: r.anchorCharacter,
        activeLine: r.activeLine,
        activeCharacter: r.activeCharacter,
    };
}

/** `vscode.TextEditorSelectionChangeKind`; absent when the source is unrecognized (`kind` is optional upstream). */
export type WireSelectionChangeKind = 1 | 2 | 3;

export function selectionChangeKindOf(source: CursorChangeSource | undefined): WireSelectionChangeKind | undefined {
    switch (source) {
        case "keyboard":
            return 1;
        case "mouse":
            return 2;
        case "command":
            return 3;
        // Stryker disable next-line ConditionalExpression: the mutant removes `default`,
        // but the function still returns undefined by falling out of the switch —
        // an equivalent mutant that no test can distinguish.
        default:
            return undefined;
    }
}

export function parseWireSelectionChangeKind(raw: unknown): WireSelectionChangeKind | undefined {
    return raw === 1 || raw === 2 || raw === 3 ? raw : undefined;
}

export function parseWireSelections(raw: unknown): IWireSelection[] {
    if (!Array.isArray(raw)) return [];
    const result: IWireSelection[] = [];
    for (const item of raw) {
        const parsed = parseWireSelection(item);
        if (parsed !== null) result.push(parsed);
    }
    return result;
}

/**
 * Upstream `IWorkspaceTextEdit.textEdit`: a `SnippetTextEdit` carries its raw template, and the core decides whether
 * it becomes a snippet session or text.
 */
export interface IWireWorkspaceTextEdit extends ITextEdit {
    readonly insertAsSnippet?: true;
    readonly keepWhitespace?: boolean;
}

export interface IWireResourceTextEdits {
    readonly resource: string;
    readonly edits: readonly IWireWorkspaceTextEdit[];
}

/**
 * Order matters: "Move to a new file" creates a file and immediately writes to it. Without
 * `overwrite`/`ignoreIfExists` a collision rejects the whole edit; `contents` is UTF-8.
 */
export type IWireWorkspaceEditOp =
    | ({ readonly kind: "text"; readonly setEndOfLine?: 1 | 2 } & IWireResourceTextEdits)
    | {
          readonly kind: "create";
          readonly resource: string;
          readonly contents?: string;
          /** Bytes that are not valid UTF-8 and would not survive {@link contents}. */
          readonly contentsBase64?: string;
          readonly overwrite?: boolean;
          readonly ignoreIfExists?: boolean;
      }
    | { readonly kind: "delete"; readonly resource: string; readonly ignoreIfNotExists?: boolean }
    | {
          readonly kind: "rename";
          readonly from: string;
          readonly to: string;
          readonly overwrite?: boolean;
          readonly ignoreIfExists?: boolean;
      };

/** Upstream `SourceTargetPair`; uris. */
export interface IWireFileOperationPair {
    readonly source?: string;
    readonly target: string;
}

/** Upstream `FileOperation`: a copy reaches the extension as a create, a move as a rename. */
export interface IWireFileOperationEvent {
    readonly operation: "create" | "copy" | "move" | "delete";
    readonly files: readonly IWireFileOperationPair[];
}

export interface IWireFileOperationParams extends IWireFileOperationEvent {
    /** `files.participants.timeout`: past it the request is cancelled and the operation goes on without edits. */
    readonly timeoutMs: number;
}

export interface IWireFileOperationSubscriptions {
    readonly will: boolean;
}

export interface IWireApplyWorkspaceEditParams {
    readonly ops: readonly IWireWorkspaceEditOp[];
    /** After applying, affected files are saved per `files.refactoring.autoSave`. */
    readonly isRefactoring?: boolean;
}

export interface IWireSaveAllParams {
    readonly includeUntitled?: boolean;
}

/** Upstream `$save(uri, { saveAs })`: `saveAs` asks the Save As dialog for the resource's open editor. */
export interface IWireSaveParams extends IWireUriParams {
    readonly saveAs?: boolean;
}

/** `null` when not open or not saved (upstream's `undefined`). */
export type IWireSaveResult = IWireUriParams | null;

/** A bare `string` in the same fields is a CSS color: the host parses it (`parseCssColor`). */
export interface ISerializedThemeColor {
    readonly $themeColor: string;
}

export type SerializedColor = string | ISerializedThemeColor;

/**
 * The fields of `ThemableDecorationAttachmentRenderOptions` the host projects: the text, its colors and italic.
 * `borderColor` only colors a swatch; sizes, margins, borders and icons have nothing to draw with in a cell.
 */
export interface SerializedDecorationAttachmentRenderOptions {
    readonly contentText?: string;
    readonly color?: SerializedColor;
    readonly backgroundColor?: SerializedColor;
    readonly borderColor?: SerializedColor;
    /** CSS strings, as the extension gave them: the host turns them into cell attributes and cell counts. */
    readonly fontStyle?: string;
    readonly fontWeight?: string;
    readonly textDecoration?: string;
    readonly margin?: string;
    readonly width?: string;
}

/** Upstream `ThemableDecorationInstanceRenderOptions`. */
export interface SerializedThemableDecorationInstanceRenderOptions {
    readonly before?: SerializedDecorationAttachmentRenderOptions;
    readonly after?: SerializedDecorationAttachmentRenderOptions;
}

/** The fields of `ThemableDecorationRenderOptions` the host projects. */
export interface SerializedThemableDecorationRenderOptions extends SerializedThemableDecorationInstanceRenderOptions {
    readonly backgroundColor?: SerializedColor;
    readonly color?: SerializedColor;
    readonly overviewRulerColor?: SerializedColor;
    /** CSS strings, as the extension gave them: the host turns them into cell attributes and a color blend. */
    readonly fontStyle?: string;
    readonly fontWeight?: string;
    readonly textDecoration?: string;
    readonly opacity?: string;
    /** `uri.toString()`, a file or a `data:` URI; a path string arrives as a `file:` URI. */
    readonly gutterIconPath?: string;
}

/**
 * Only the fields the host projects: `overviewRulerColor` marks the scrollbar, `gutterIconPath` puts a glyph in the
 * gutter's glyph lane,
 * `backgroundColor`/`color` paint the text, `fontStyle`/`fontWeight`/`textDecoration` add cell attributes,
 * `opacity` fades the text, `before`/`after` draw cells at its edges; borders, outlines and sizes have nothing to
 * draw with in a cell.
 */
export interface SerializedDecorationRenderOptions extends SerializedThemableDecorationRenderOptions {
    readonly isWholeLine?: boolean;
    /** `vscode.DecorationRangeBehavior`. */
    readonly rangeBehavior?: number;
    readonly overviewRulerLane?: number;
    readonly light?: SerializedThemableDecorationRenderOptions;
    readonly dark?: SerializedThemableDecorationRenderOptions;
}

/** Upstream `DecorationInstanceRenderOptions`. */
export interface SerializedDecorationInstanceRenderOptions extends SerializedThemableDecorationInstanceRenderOptions {
    readonly light?: SerializedThemableDecorationInstanceRenderOptions;
    readonly dark?: SerializedThemableDecorationInstanceRenderOptions;
}

/** `vscode.DecorationOptions`; a bare `Range` goes without `renderOptions` and `hoverMessage`. */
export interface IWireDecorationOptions {
    readonly range: IRange;
    readonly renderOptions?: SerializedDecorationInstanceRenderOptions;
    /** Raw markdown of each non-blank `hoverMessage` entry, as `contents` of a hover provider; absent — none. */
    readonly hoverMessage?: readonly string[];
}

export interface IWireCreateDecorationType {
    readonly key: number;
    readonly options: SerializedDecorationRenderOptions;
}

export interface IWireSetDecorations {
    readonly key: number;
    readonly uri: string;
    readonly ranges: readonly IWireDecorationOptions[];
    /** The host currently decorates the resource in all groups and ignores this field. */
    readonly groupId: number;
}

export interface IWireRevealRange {
    readonly uri: string;
    readonly groupId: number;
    readonly range: IRange;
    /** `vscode.TextEditorRevealType`. */
    readonly revealType: number;
}

/** Upstream `$registerDecorationProvider(handle, label)`. */
export interface IWireFileDecorationProvider {
    readonly handle: number;
    readonly extensionId: string;
}

export interface IWireFileDecorationProviderHandle {
    readonly handle: number;
}

/** Upstream `$onDidChange`: `null` means every resource. */
export interface IWireFileDecorationsChanged {
    readonly handle: number;
    readonly uris: readonly string[] | null;
}

/** Upstream `$provideDecorations`: one batch of a tick's requests to one provider. */
export interface IWireProvideFileDecorations {
    readonly handle: number;
    readonly requests: readonly { readonly id: number; readonly uri: string }[];
}

/** Upstream `DecorationData` as an object; `colorId` is the `ThemeColor` id. */
export interface IWireFileDecoration {
    readonly propagate?: boolean;
    readonly tooltip?: string;
    readonly badge?: string;
    readonly colorId?: string;
}

/** By request id; a resource without a decoration (or whose provider failed) has no key. */
export type WireFileDecorationReply = Readonly<Record<number, IWireFileDecoration>>;

export interface IWireDisposeDecorationType {
    readonly key: number;
}

export function parseRange(raw: unknown): IRange | null {
    if (typeof raw !== "object" || raw === null) return null;
    // `Range.toJSON()` is a pair: that is what a `vscode.Range` becomes on the JSON fallback of the transport.
    const r = raw as { start?: unknown; end?: unknown };
    const [start, end] = (Array.isArray(raw) ? raw : [r.start, r.end]) as (
        | { line?: unknown; character?: unknown }
        | undefined
    )[];
    if (
        start == null ||
        end == null ||
        !isFiniteNumber(start.line) ||
        !isFiniteNumber(start.character) ||
        !isFiniteNumber(end.line) ||
        !isFiniteNumber(end.character)
    ) {
        return null;
    }
    return createRange(start.line, start.character, end.line, end.character);
}

/**
 * Upstream `IResolvedTextEditorConfiguration` without `indentSize` (Diode's is `tabSize`) and `lineNumbers` (Diode
 * draws plain numbers and has no `editor.lineNumbers`).
 */
export interface IWireEditorOptions {
    readonly tabSize: number;
    readonly insertSpaces: boolean;
    /** `vscode.TextEditorCursorStyle`: an unset `editor.cursorStyle` is `Line`, upstream's default. */
    readonly cursorStyle: number;
}

/** Upstream `IEditorPropertiesChangeData` of one visible editor: a property is present only when it changed. */
export interface IWireEditorPropertiesChanged {
    readonly uri: string;
    readonly groupId: number;
    /** All of them when any changed, as upstream. */
    readonly options?: IWireEditorOptions;
    /** Upstream `codeEditor.getVisibleRanges()`: never empty. */
    readonly visibleRanges?: readonly IRange[];
}

/** `null` for a message without an editor address; a malformed property is dropped, not the message. */
export function parseWireEditorPropertiesChanged(raw: unknown): IWireEditorPropertiesChanged | null {
    // A primitive reads as an object without an address.
    const p = raw as
        | { uri?: unknown; groupId?: unknown; options?: unknown; visibleRanges?: unknown }
        | null
        | undefined;
    if (typeof p?.uri !== "string" || !isFiniteNumber(p.groupId)) return null;
    const options = parseWireEditorOptions(p.options);
    const visibleRanges = parseWireVisibleRanges(p.visibleRanges);
    return {
        uri: p.uri,
        groupId: p.groupId,
        ...(options !== undefined ? { options } : {}),
        ...(visibleRanges !== undefined ? { visibleRanges } : {}),
    };
}

function parseWireEditorOptions(raw: unknown): IWireEditorOptions | undefined {
    const o = raw as { tabSize?: unknown; insertSpaces?: unknown; cursorStyle?: unknown } | null | undefined;
    if (!isFiniteNumber(o?.tabSize) || typeof o.insertSpaces !== "boolean" || !isFiniteNumber(o.cursorStyle)) {
        return undefined;
    }
    return { tabSize: o.tabSize, insertSpaces: o.insertSpaces, cursorStyle: o.cursorStyle };
}

function parseWireSideVisibleRanges(raw: unknown): IRange[][] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const sides: IRange[][] = [];
    for (const side of raw) {
        const ranges = parseWireVisibleRanges(side);
        if (ranges === undefined) return undefined;
        sides.push(ranges);
    }
    return sides;
}

/** `undefined` unless a non-empty list of valid ranges: an editor always shows something. */
function parseWireVisibleRanges(raw: unknown): IRange[] | undefined {
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    const ranges = raw.map(parseRange);
    return ranges.every((range) => range !== null) ? ranges : undefined;
}

/** Base64: a `Uint8Array` does not survive a JSON round-trip. */
export interface IWireReadFileResult {
    content: string;
}

/** `content` is base64. */
export interface IWireWriteFileParams {
    readonly uri: string;
    readonly content: string;
}

/** `vscode.FileStat`; `permissions` only when it is exactly `FilePermission.Readonly`. */
export interface IWireFileStat {
    readonly type: number;
    readonly ctime: number;
    readonly mtime: number;
    readonly size: number;
    readonly permissions?: 1;
}

/** `readonly` is the subset of `schemes` without write support (`isReadonly` or no `writeFile`). */
export interface IWireFileSystemSchemes extends IWireSchemes {
    readonly readonly?: readonly string[];
}

/** A string, not base64: the provider returns text. `null` means the scheme provider declined to provide the resource. */
export interface IWireTextContentResult {
    content: string | null;
}

export interface IWireScheme {
    readonly scheme: string;
}

export interface IWireSchemes {
    readonly schemes: readonly string[];
}

export interface IWireChangedFiles {
    readonly uris: readonly string[];
}

/**
 * `pattern` is a glob relative to `base` (a `RelativePattern` pair): the subprocess converts
 * a string `GlobPattern` to it itself, substituting the workspace folder.
 */
export interface IWireWatcherCreate {
    readonly id: number;
    readonly base: string;
    readonly pattern: string;
    readonly ignoreCreateEvents: boolean;
    readonly ignoreChangeEvents: boolean;
    readonly ignoreDeleteEvents: boolean;
}

export interface IWireWatcherDispose {
    readonly id: number;
}

export interface IWireWatcherEvent {
    readonly type: "created" | "changed" | "deleted";
    readonly uri: string;
}

export interface IWireWatcherEvents {
    readonly id: number;
    readonly events: readonly IWireWatcherEvent[];
}

/** Malformed entries are silently dropped. */
export function parseWireWatcherEvents(raw: unknown): IWireWatcherEvents | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as { id?: unknown; events?: unknown };
    if (typeof p.id !== "number" || !Array.isArray(p.events)) return null;
    const events: IWireWatcherEvent[] = [];
    for (const item of p.events) {
        if (typeof item !== "object" || item === null) continue;
        const e = item as { type?: unknown; uri?: unknown };
        if (e.type !== "created" && e.type !== "changed" && e.type !== "deleted") continue;
        if (typeof e.uri !== "string" || e.uri === "") continue;
        events.push({ type: e.type, uri: e.uri });
    }
    return { id: p.id, events };
}

/**
 * Only `kind` is sent: the theme name is not promised to extensions. Also seeded at handshake —
 * `activeColorTheme` must be correct already in `activate()`.
 */
export interface IWireColorTheme {
    /** `vscode.ColorThemeKind`: 1 Light, 2 Dark, 3 HighContrast, 4 HighContrastLight. */
    readonly kind: 1 | 2 | 3 | 4;
}

export function parseWireColorTheme(raw: unknown): IWireColorTheme | null {
    if (typeof raw !== "object" || raw === null) return null;
    const kind = (raw as Record<string, unknown>).kind;
    if (kind !== 1 && kind !== 2 && kind !== 3 && kind !== 4) return null;
    return { kind };
}

/** Upstream `$onDidChangeWindowFocus`: the terminal's focus report. */
export interface IWireWindowFocus {
    readonly focused: boolean;
}

/** Upstream `$onDidChangeWindowActive`: input within the last minute or so. */
export interface IWireWindowActive {
    readonly active: boolean;
}

/** The boolean `key` of a window-state message; `null` for anything else. */
export function parseWireWindowStateFlag(raw: unknown, key: "focused" | "active"): boolean | null {
    // A primitive indexes to `undefined` like an object without the key; only null/undefined can't be indexed.
    const value = (raw as Partial<Record<string, unknown>> | null | undefined)?.[key];
    return typeof value === "boolean" ? value : null;
}

// A quick input session is addressed by `handle` (a counter shared with window.progress.*):
// the extension uses it to cancel the prompt with its token, and the host to request validation.

export type WireValidationSeverity = "error" | "warning" | "info";

export interface IWireInputBoxRequest {
    readonly handle: number;
    readonly title?: string;
    readonly prompt?: string;
    readonly placeHolder?: string;
    readonly value?: string;
    readonly valueSelection?: readonly [number, number];
    readonly password: boolean;
    readonly ignoreFocusOut?: boolean;
    /** Without the flag the host skips the `window.inputBox.validate` round-trip. */
    readonly validates: boolean;
}

/** A `showQuickPick` row, addressed by position; `detail` is searched (`matchOnDetail`) even when not on screen. */
export interface IWireQuickPickItem {
    readonly label: string;
    readonly description?: string;
    readonly detail?: string;
    readonly alwaysShow?: boolean;
    /** Only a `ThemeIcon`; an image path stays with the extension. */
    readonly icon?: IWireThemeIcon;
    /** Picks the file icon when {@link icon} is `ThemeIcon.File` or `ThemeIcon.Folder`. */
    readonly resourceUri?: string;
    /**
     * The label of the `QuickPickItemKind.Separator` right before this item (the last of several in a row);
     * `""` is a separator without a label. Separators themselves are not sent, so indices do not shift.
     */
    readonly separatorLabel?: string;
}

export interface IWireQuickPickRequest {
    readonly handle: number;
    readonly title?: string;
    readonly placeHolder?: string;
    readonly prompt?: string;
    readonly matchOnDescription: boolean;
    readonly matchOnDetail: boolean;
    readonly canPickMany: boolean;
    readonly ignoreFocusOut?: boolean;
    readonly items: readonly IWireQuickPickItem[];
    /** Empty without `canPickMany`. */
    readonly picked: readonly number[];
    /** Upstream `$show` before `$setItems`: `items` will come in {@link IWireQuickPickItems}. */
    readonly itemsPending?: boolean;
}

/** The answer to a request sent with `itemsPending`. */
export interface IWireQuickPickItems {
    readonly handle: number;
    readonly items: readonly IWireQuickPickItem[];
    readonly picked: readonly number[];
}

/** Upstream `$onItemSelected`, behind `QuickPickOptions.onDidSelectItem`. */
export interface IWireQuickPickDidSelectItem {
    readonly handle: number;
    readonly index: number;
}

export interface IWireValidationMessage {
    readonly message: string;
    readonly severity: WireValidationSeverity;
}

export interface IWireInputBoxValidate {
    readonly handle: number;
    readonly value: string;
}

export interface IWireQuickInputCancel {
    readonly handle: number;
}

/** `null` means the user cancelled. */
export interface IWireInputBoxResult {
    readonly value: string | null;
}

/**
 * Indices into the extension's `items`, not the items: `showQuickPick<T>` must return
 * ITS OWN objects. `null` means cancelled.
 */
export interface IWireQuickPickResult {
    readonly indices: readonly number[] | null;
}

export function parseWireInputBoxResult(raw: unknown): IWireInputBoxResult {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return { value: null };
    const { value } = raw as { value?: unknown };
    return { value: typeof value === "string" ? value : null };
}

export function parseWireQuickPickResult(raw: unknown): IWireQuickPickResult {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return { indices: null };
    const { indices } = raw as { indices?: unknown };
    if (!Array.isArray(indices)) return { indices: null };
    return { indices: indices.filter((i): i is number => Number.isInteger(i) && i >= 0) };
}

// Upstream shape (`$createOrUpdate`/`$onDid*`): properties travel as a DIFF, user actions
// as events; `handle` is a counter shared with `showQuickPick` prompts.

/**
 * `handle` is an index into the extension's `items`: separators are not sent, so positions diverge;
 * a separator rides on the item after it as `separatorLabel`.
 */
export interface IWireQuickPickSessionItem extends IWireQuickPickItem {
    readonly handle: number;
}

/** The handle of `QuickInputButtons.Back`, as upstream; any other handle is an index in the extension's `buttons`. */
export const QUICK_INPUT_BACK_HANDLE = -1;

/** Upstream `TransferQuickInputButton`. */
export interface IWireQuickInputButton {
    readonly handle: number;
    /** A `ThemeIcon` id; an image path stays with the extension. */
    readonly icon?: string;
    readonly tooltip?: string;
    /** `QuickInputButtonLocation`. */
    readonly location?: number;
    /** `toggle.checked`; absent on a button that is no toggle. */
    readonly checked?: boolean;
}

/** Absent means "untouched", `null` means "reset to `undefined`" (upstream `_pendingUpdate`). */
export interface IWireQuickPickUpdate {
    readonly handle: number;
    /** Only in the first update, the one that creates the host's side: `window.createInputBox`. */
    readonly inputBox?: boolean;
    readonly visible?: boolean;
    readonly title?: string | null;
    readonly step?: number | null;
    readonly totalSteps?: number | null;
    readonly placeholder?: string | null;
    readonly prompt?: string | null;
    readonly value?: string;
    /** `null` selects the whole value, as upstream's unset `InputBox.valueSelection`. */
    readonly valueSelection?: readonly [number, number] | null;
    readonly password?: boolean;
    readonly ignoreFocusOut?: boolean;
    readonly enabled?: boolean;
    readonly busy?: boolean;
    readonly validationMessage?: IWireValidationMessage | null;
    readonly buttons?: readonly IWireQuickInputButton[];
    readonly canSelectMany?: boolean;
    readonly matchOnDescription?: boolean;
    readonly matchOnDetail?: boolean;
    readonly keepScrollPosition?: boolean;
    readonly items?: readonly IWireQuickPickSessionItem[];
    /** Item handles. */
    readonly activeItems?: readonly number[];
    /** Item handles. */
    readonly selectedItems?: readonly number[];
}

export interface IWireQuickPickDispose {
    readonly handle: number;
}

/** Upstream `$onDid*` as a single notification. */
export type IWireQuickPickEvent =
    | { readonly handle: number; readonly kind: "changeValue"; readonly value: string }
    | { readonly handle: number; readonly kind: "accept" }
    | { readonly handle: number; readonly kind: "changeActive"; readonly items: readonly number[] }
    | { readonly handle: number; readonly kind: "changeSelection"; readonly items: readonly number[] }
    | { readonly handle: number; readonly kind: "hide" }
    | {
          readonly handle: number;
          readonly kind: "triggerButton";
          readonly button: number;
          /** The new state of a toggle. */
          readonly checked?: boolean;
      };

export function parseWireQuickPickEvent(raw: unknown): IWireQuickPickEvent | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as {
        handle?: unknown;
        kind?: unknown;
        value?: unknown;
        items?: unknown;
        button?: unknown;
        checked?: unknown;
    };
    if (typeof p.handle !== "number") return null;
    const handle = p.handle;
    switch (p.kind) {
        case "changeValue":
            return typeof p.value === "string" ? { handle, kind: "changeValue", value: p.value } : null;
        case "accept":
        case "hide":
            return { handle, kind: p.kind };
        case "triggerButton":
            if (typeof p.button !== "number") return null;
            return {
                handle,
                kind: "triggerButton",
                button: p.button,
                ...(typeof p.checked === "boolean" ? { checked: p.checked } : {}),
            };
        case "changeActive":
        case "changeSelection":
            if (!Array.isArray(p.items)) return null;
            return { handle, kind: p.kind, items: p.items.filter((i): i is number => Number.isInteger(i)) };
        default:
            return null;
    }
}

/** Dialog filter: the extension's `{ "Images": ["png", "jpg"] }` as an array of pairs. */
export interface IWireDialogFilter {
    readonly name: string;
    readonly extensions: readonly string[];
}

export interface IWireOpenDialogRequest {
    readonly defaultUri?: string;
    readonly openLabel?: string;
    readonly canSelectFiles?: boolean;
    readonly canSelectFolders?: boolean;
    readonly canSelectMany?: boolean;
    readonly filters?: readonly IWireDialogFilter[];
    readonly title?: string;
}

export interface IWireSaveDialogRequest {
    readonly defaultUri?: string;
    readonly saveLabel?: string;
    readonly filters?: readonly IWireDialogFilter[];
    readonly title?: string;
}

export interface IWireOpenDialogResult {
    readonly uris: readonly string[] | null;
}

export interface IWireSaveDialogResult {
    readonly uri: string | null;
}

export function parseWireOpenDialogResult(raw: unknown): IWireOpenDialogResult {
    const uris = (raw as { uris?: unknown } | null | undefined)?.uris;
    if (!Array.isArray(uris)) return { uris: null };
    return { uris: uris.filter((uri): uri is string => typeof uri === "string") };
}

export function parseWireSaveDialogResult(raw: unknown): IWireSaveDialogResult {
    const uri = (raw as { uri?: unknown } | null | undefined)?.uri;
    return { uri: typeof uri === "string" ? uri : null };
}

export interface IWireWorkspaceFolderToAdd {
    readonly uri: string;
    readonly name: string;
}

/** Upstream `$updateWorkspaceFolders`; its checks have already passed. */
export interface IWireUpdateWorkspaceFolders {
    readonly extensionId: string | null;
    readonly index: number;
    readonly deleteCount: number;
    readonly foldersToAdd: readonly IWireWorkspaceFolderToAdd[];
}

// A message with buttons is a request: it waits for a choice. There is no prompt address:
// `show*Message` has no cancellation token.

export type WireMessageSeverity = "error" | "warn" | "info";

export interface IWireMessageItem {
    readonly title: string;
    /** Returned when a modal message is dismissed with Escape; ignored for non-modal ones (as upstream). */
    readonly isCloseAffordance: boolean;
}

export interface IWireShowMessageRequest {
    readonly severity: WireMessageSeverity;
    readonly message: string;
    /** Modal only. */
    readonly detail?: string;
    readonly modal: boolean;
    readonly items: readonly IWireMessageItem[];
}

/** An index into `items`, not the item: the extension gets back ITS OWN object. `null` means dismissed without a choice. */
export interface IWireShowMessageResult {
    readonly index: number | null;
}

export function parseWireShowMessageResult(raw: unknown): IWireShowMessageResult {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return { index: null };
    const { index } = raw as { index?: unknown };
    if (!Number.isInteger(index)) return { index: null };
    const value = index as number;
    return { index: value >= 0 ? value : null };
}

// Clipboard and links live on the host: it owns the terminal (OSC 52) and the right to launch the system handler.

export interface IWireClipboardText {
    readonly text: string;
}

export function parseWireClipboardText(raw: unknown): IWireClipboardText {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return { text: "" };
    const { text } = raw as { text?: unknown };
    return { text: typeof text === "string" ? text : "" };
}

/** Arrives before the first activation: `env.machineId`, `env.shell`, `env.appRoot` and `env.logLevel` are synchronous and read already in `activate()`. */
export interface IWireEnvInitialize {
    readonly machineId: string;
    readonly shell: string;
    readonly appRoot: string;
    /** The API's `LogLevel` (Off 0 … Error 5), not the core's numbering. */
    readonly logLevel: LogLevel;
    /** The levels set for single output channels; the others follow {@link logLevel}. */
    readonly channelLogLevels: readonly IWireChannelLogLevel[];
    /** One per diode launch: survives an extension host restart. */
    readonly sessionId: string;
    /** `Date.toUTCString()` of the first launch; `env.isNewAppInstall` is computed from it. */
    readonly firstSessionDate: string;
}

/** An output channel's own level, in the API's numbering. */
export interface IWireChannelLogLevel {
    readonly channel: string;
    readonly logLevel: LogLevel;
}

/** `env.didChangeLogLevel`: the new level of the window or of one output channel, in the API's numbering. */
export interface IWireEnvLogLevel {
    readonly logLevel: LogLevel;
    /** Upstream's `resource`. A level equal to the window's means the channel follows the window again. */
    readonly channel?: string;
}

export interface IWireEnvironmentVariableCollections {
    readonly collections: readonly (readonly [string, SerializableEnvironmentVariableCollection])[];
}

/** Without `collection` it is empty. */
export interface IWireSetEnvironmentVariableCollection {
    readonly extensionId: string;
    readonly persistent: boolean;
    readonly collection?: SerializableEnvironmentVariableCollection;
    readonly description: SerializableEnvironmentDescriptionMap;
}

/** Replace, Append, Prepend as numbers: the enum would pull the merge module into the subprocess bundle (lazy chunk budget). */
const MUTATOR_TYPES: readonly number[] = [1, 2, 3];

function parseWireEnvironmentScope(raw: unknown): IEnvironmentVariableScope | undefined | null {
    if (raw === undefined) return undefined;
    if (typeof raw !== "object" || raw === null) return null;
    const folder = (raw as { workspaceFolder?: unknown }).workspaceFolder;
    if (folder === undefined) return {};
    const { uri, name, index } = (typeof folder === "object" && folder !== null ? folder : {}) as {
        uri?: unknown;
        name?: unknown;
        index?: unknown;
    };
    if (typeof uri !== "string" || typeof name !== "string" || typeof index !== "number") return null;
    return { workspaceFolder: { uri, name, index } };
}

export function parseWireEnvironmentVariableMutator(raw: unknown): IEnvironmentVariableMutator | null {
    const { variable, value, type, options, scope } = (raw ?? {}) as Record<string, unknown>;
    if (typeof variable !== "string" || typeof value !== "string") return null;
    if (!MUTATOR_TYPES.includes(type as number)) return null;
    const parsedScope = parseWireEnvironmentScope(scope);
    if (parsedScope === null) return null;
    const { applyAtProcessCreation, applyAtShellIntegration } = (
        typeof options === "object" && options !== null ? options : {}
    ) as { applyAtProcessCreation?: unknown; applyAtShellIntegration?: unknown };
    return {
        variable,
        value,
        type: type as EnvironmentVariableMutatorType,
        options: {
            ...(typeof applyAtProcessCreation === "boolean" ? { applyAtProcessCreation } : {}),
            ...(typeof applyAtShellIntegration === "boolean" ? { applyAtShellIntegration } : {}),
        },
        ...(parsedScope === undefined ? {} : { scope: parsedScope }),
    };
}

export function parseWireEnvironmentVariableEntries(raw: unknown): [string, IEnvironmentVariableMutator][] {
    if (!Array.isArray(raw)) return [];
    const entries: [string, IEnvironmentVariableMutator][] = [];
    for (const entry of raw as unknown[]) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
        const mutator = parseWireEnvironmentVariableMutator(entry[1]);
        if (mutator !== null) entries.push([entry[0], mutator]);
    }
    return entries;
}

export function parseWireEnvironmentVariableCollections(
    raw: unknown,
): [string, [string, IEnvironmentVariableMutator][]][] {
    const collections = (raw as { collections?: unknown } | null)?.collections;
    if (!Array.isArray(collections)) return [];
    const result: [string, [string, IEnvironmentVariableMutator][]][] = [];
    for (const entry of collections as unknown[]) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
        result.push([entry[0], parseWireEnvironmentVariableEntries(entry[1])]);
    }
    return result;
}

export function parseWireEnvironmentDescriptions(raw: unknown): [string, IEnvironmentVariableCollectionDescription][] {
    if (!Array.isArray(raw)) return [];
    const result: [string, IEnvironmentVariableCollectionDescription][] = [];
    for (const entry of raw as unknown[]) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") continue;
        const { description, scope } = (typeof entry[1] === "object" && entry[1] !== null ? entry[1] : {}) as {
            description?: unknown;
            scope?: unknown;
        };
        const parsedScope = parseWireEnvironmentScope(scope);
        if (parsedScope === null) continue;
        result.push([
            entry[0],
            { description: typeof description === "string" ? description : undefined, scope: parsedScope },
        ]);
    }
    return result;
}

export interface IWireUriHandlerRegistration {
    readonly extensionId: string;
}

export interface IWireHandleUri {
    readonly extensionId: string;
    readonly uri: string;
}

export function parseWireHandleUri(raw: unknown): IWireHandleUri {
    const { extensionId, uri } = (typeof raw === "object" && raw !== null ? raw : {}) as {
        extensionId?: unknown;
        uri?: unknown;
    };
    if (typeof extensionId !== "string" || typeof uri !== "string") {
        throw new Error("window.handleUri: extensionId and uri must be strings");
    }
    return { extensionId, uri };
}

export interface IWireOpenExternalResult {
    readonly opened: boolean;
}

export function parseWireOpenExternalResult(raw: unknown): boolean {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return false;
    return (raw as { opened?: unknown }).opened === true;
}

// A secret is addressed by "extension id + key": each extension has its own slot, as upstream.

export interface IWireSecretRef {
    readonly extensionId: string;
    readonly key: string;
}

export interface IWireSecretWrite extends IWireSecretRef {
    readonly value: string;
}

export function parseWireSecretRef(raw: unknown): IWireSecretRef | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the field checks below reject a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as { extensionId?: unknown; key?: unknown };
    if (typeof p.extensionId !== "string" || p.extensionId === "") return null;
    if (typeof p.key !== "string" || p.key === "") return null;
    return { extensionId: p.extensionId, key: p.key };
}

export interface IWireSecretKeysRequest {
    readonly extensionId: string;
}

export interface IWireSecretKeys {
    readonly keys: readonly string[];
}

export interface IWireSecretValue {
    readonly value: string | null;
}

/** The whole dictionary; `shared` means `globalState`, otherwise `workspaceState`. */
export interface IWireMementoUpdate {
    readonly extensionId: string;
    readonly shared: boolean;
    readonly value: Readonly<Record<string, unknown>>;
}

export function parseWireMementoValue(raw: unknown): Readonly<Record<string, unknown>> {
    return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export function parseWireSecretValue(raw: unknown): string | undefined {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the field check below rejects a non-object anyway
    if (typeof raw !== "object" || raw === null) return undefined;
    const { value } = raw as { value?: unknown };
    return typeof value === "string" ? value : undefined;
}

export function parseWireSecretKeys(raw: unknown): string[] {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the field check below rejects a non-object anyway
    if (typeof raw !== "object" || raw === null) return [];
    const { keys } = raw as { keys?: unknown };
    if (!Array.isArray(keys)) return [];
    return keys.filter((k): k is string => typeof k === "string");
}

/**
 * `exports` do not travel over the wire (`activate()` provides them in the subprocess); without
 * a remote extension host `extensionKind` is always `UI`, a subprocess constant.
 */
export interface IWireExtensionDescription {
    readonly id: string;
    readonly extensionPath: string;
    readonly packageJSON: Readonly<Record<string, unknown>>;
    readonly isActive: boolean;
}

export interface IWireExtensionCatalog {
    readonly extensions: readonly IWireExtensionDescription[];
}

/** Invalid entries are dropped one by one: losing one neighbor beats losing all. */
export function parseWireExtensionCatalog(raw: unknown): IWireExtensionCatalog | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the field check below rejects a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const { extensions } = raw as { extensions?: unknown };
    if (!Array.isArray(extensions)) return null;
    const parsed: IWireExtensionDescription[] = [];
    for (const entry of extensions) {
        if (typeof entry !== "object" || entry === null) continue;
        const e = entry as { id?: unknown; extensionPath?: unknown; packageJSON?: unknown; isActive?: unknown };
        if (typeof e.id !== "string" || e.id === "") continue;
        if (typeof e.extensionPath !== "string" || e.extensionPath === "") continue;
        const packageJSON =
            typeof e.packageJSON === "object" && e.packageJSON !== null
                ? (e.packageJSON as Record<string, unknown>)
                : {};
        parsed.push({ id: e.id, extensionPath: e.extensionPath, packageJSON, isActive: e.isActive === true });
    }
    return { extensions: parsed };
}

export function parseWireExtensionId(raw: unknown): string | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the field check below rejects a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const { id } = raw as { id?: unknown };
    return typeof id === "string" && id !== "" ? id : null;
}

export interface IWireExtensionId {
    readonly id: string;
}

/** Exactly one of `mainPath`/`source` (`source` also needs `filename`); the receiver validates. */
export interface IWireActivateExtensionParams {
    readonly id: string;
    readonly mainPath?: string;
    readonly source?: string;
    readonly filename?: string;
    /** `"type"` from package.json as is: the side parsing the params normalizes it. */
    readonly moduleType: unknown;
    readonly extensionPath?: string;
    readonly globalStoragePath: string;
    /** `null` when no folder is open. */
    readonly storagePath: string | null;
    readonly logPath: string;
    /** `get` is synchronous for the extension. */
    readonly globalState: Readonly<Record<string, unknown>>;
    readonly workspaceState: Readonly<Record<string, unknown>>;
}

/** Both directions: the host also executes commands registered by extensions. */
export interface IWireExecuteCommandParams {
    readonly id: string;
    readonly args: readonly unknown[];
}

export interface IWireCommandId {
    readonly id: string;
}

export interface IWireRegisterCommandParams extends IWireCommandId {
    /** `registerTextEditorCommand`: keys wait for its answer, an edit built on a stale version would be refused. */
    readonly textEditor?: true;
}

export interface IWireChangeLanguageParams {
    readonly uri: string;
    readonly languageId: string;
}

export interface IWireChangeLanguageResult {
    /** `false`: the core has no model of this document yet; the language is applied when it gets one. */
    readonly applied: boolean;
}

export interface IWireDocumentLanguage {
    /** `null`: no registered language claims this path. */
    readonly languageId: string | null;
}
