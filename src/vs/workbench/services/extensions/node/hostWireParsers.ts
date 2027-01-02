import type { IRange } from "../../../../editor/common/core/iRange.ts";
import type {
    InlayHint,
    InlayHintDetails,
    InlayHintKind,
    InlayHintLabelPart,
} from "../../../../editor/common/languages/iInlayHintsSource.ts";
import type { ICoreRenameLocation } from "../../../../editor/common/languages/iRenameSource.ts";
import type {
    ISemanticTokens,
    ISemanticTokensEdits,
} from "../../../../editor/common/languages/iSemanticTokensSource.ts";
import { createFoldingRegion, type IFoldingRegion } from "../../../../editor/contrib/folding/iFoldingRegion.ts";
import { FilePermission, type IStat } from "../../../../platform/files/common/files.ts";
import type {
    IEnvironmentVariableCollectionDescription,
    IEnvironmentVariableMutator,
} from "../../../../platform/terminal/common/environmentVariable.ts";
import type { IExtensionInlayHint } from "../../../api/common/iExtensionLanguageFeatures.ts";
import { themeColorIdOf } from "../../../api/common/serializedColor.ts";
import type {
    IWireShellQuotedString,
    IWireShellQuotingOptions,
    IWireTask,
    IWireTaskDefinition,
    IWireTaskExecutionId,
    IWireTaskFilter,
    IWireTaskPresentation,
    IWireTaskProviderHandle,
    IWireTaskProviderRegistration,
    WireTaskExecuteRequest,
    WireTaskExecutionKind,
} from "../../../api/common/taskWireTypes.ts";
import {
    isFiniteNumber,
    type IWireCloseGroupsParams,
    type IWireCloseTabsParams,
    type IWireCodeLens,
    type IWireCodeLensCommand,
    type IWireCodeLensList,
    type IWireConfigurationUpdate,
    type IWireCreateUntitledParams,
    type IWireDecorationOptions,
    type IWireDiagnosticsPublish,
    type IWireDialogFilter,
    type IWireEditorEdit,
    type IWireFileDecoration,
    type IWireFileDecorationProvider,
    type IWireFileDecorationProviderHandle,
    type IWireFileDecorationsChanged,
    type IWireInputBoxRequest,
    type IWireLanguageConfiguration,
    type IWireLanguageFilter,
    type IWireLanguageProviderRegistration,
    type IWireLanguageProviderUnregistration,
    type IWireLanguageStatusCommand,
    type IWireLanguageStatusItem,
    type IWireMementoUpdate,
    type IWireMessageItem,
    type IWireOpenDialogRequest,
    type IWireOpenTextDocumentParams,
    type IWireOutputAppend,
    type IWireOutputChannel,
    type IWireOutputRegisterLog,
    type IWireOutputShow,
    type IWireOutputWrite,
    type IWireProgressEnd,
    type IWireProgressReport,
    type IWireProgressStart,
    type IWireProviderHandle,
    type IWireQuickInputButton,
    type IWireQuickPickItem,
    type IWireQuickPickItems,
    type IWireQuickPickRequest,
    type IWireQuickPickSessionItem,
    type IWireQuickPickUpdate,
    type IWireSaveDialogRequest,
    type IWireSecretWrite,
    type IWireSemanticTokensLegend,
    type IWireShowMessageRequest,
    type IWireShowTextDocumentParams,
    type IWireStatusBarItem,
    type IWireStatusBarItemDispose,
    type IWireTerminalCreate,
    type IWireTerminalExecuteCommand,
    type IWireTerminalLink,
    type IWireTerminalLocation,
    type IWireTerminalProfileProvider,
    type IWireTerminalPtyData,
    type IWireTerminalPtyExit,
    type IWireTerminalPtyName,
    type IWireTerminalPtyOverrideDimensions,
    type IWireTerminalRef,
    type IWireTerminalSendText,
    type IWireTerminalShow,
    type IWireTerminalTarget,
    type IWireUpdateWorkspaceFolders,
    type IWireValidationMessage,
    type IWireWatcherCreate,
    type IWireWorkspaceEditOp,
    type IWireWorkspaceFolderToAdd,
    type IWireWorkspaceSymbolProviderRegistration,
    type IWireWorkspaceTextEdit,
    parseRange,
    parseWireEnvironmentDescriptions,
    parseWireEnvironmentVariableEntries,
    parseWireSecretRef,
    parseWireSelections,
    parseWireShellArgs,
    parseWireStringArray,
    parseWireStringRecord,
    type SerializedColor,
    WIRE_LANGUAGE_FEATURE_KINDS,
    type WireCodeLensCacheId,
    type WireConfigurationTarget,
    type WireFoldingRange,
    type WireLanguageFeatureKind,
    type WireLanguageStatusSeverity,
    type WireMarker,
    type WireMessageSeverity,
    type WireOutputLevel,
    type WireProgressLocation,
    type WireRenamePrepare,
    type WireSemanticTokensResult,
    type WireValidationSeverity,
} from "../../../api/common/wireTypes.ts";
import type { IFileIndexResult, IFileQueryResult, IRawFileMatch } from "../../search/common/fileSearch.ts";

import { tooltipField } from "./tooltipWireParser.ts";
import { parseWireThemeIcon } from "./treeViewWireParsers.ts";

export function parseWireShowTextDocumentParams(raw: unknown): IWireShowTextDocumentParams | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.uri !== "string" || obj.uri === "") return null;
    const selections = Array.isArray(obj.selection) ? null : obj.selection;
    return {
        uri: obj.uri,
        ...(isFiniteNumber(obj.viewColumn) ? { viewColumn: obj.viewColumn } : {}),
        ...(typeof obj.preserveFocus === "boolean" ? { preserveFocus: obj.preserveFocus } : {}),
        ...(typeof selections === "object" && selections !== null
            ? { selection: parseWireSelections([selections])[0] }
            : {}),
    };
}

/** A wrong-shaped encoding is dropped: the document opens as if none were asked. */
export function parseWireOpenTextDocumentParams(raw: unknown): IWireOpenTextDocumentParams | null {
    // Primitives aren't rejected separately: their fields read as undefined.
    const obj = (raw ?? {}) as Record<string, unknown>;
    if (typeof obj.uri !== "string") return null;
    return { uri: obj.uri, ...(typeof obj.encoding === "string" ? { encoding: obj.encoding } : {}) };
}

/** A field of the wrong shape is dropped. */
export function parseWireCreateUntitledParams(raw: unknown): IWireCreateUntitledParams {
    // Primitives aren't rejected separately: their fields read as undefined.
    const obj = (raw ?? {}) as Record<string, unknown>;
    return {
        ...(typeof obj.uri === "string" ? { uri: obj.uri } : {}),
        ...(typeof obj.content === "string" ? { content: obj.content } : {}),
        ...(typeof obj.language === "string" ? { language: obj.language } : {}),
        ...(typeof obj.encoding === "string" ? { encoding: obj.encoding } : {}),
    };
}

export function parseWireCloseTabsParams(raw: unknown): IWireCloseTabsParams | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.tabs)) return null;
    const tabs: { groupId: number; uri: string }[] = [];
    for (const rawTab of obj.tabs as unknown[]) {
        if (typeof rawTab !== "object" || rawTab === null) return null;
        const t = rawTab as Record<string, unknown>;
        if (!isFiniteNumber(t.groupId) || typeof t.uri !== "string") return null;
        tabs.push({ groupId: t.groupId, uri: t.uri });
    }
    return { tabs };
}

export function parseWireCloseGroupsParams(raw: unknown): IWireCloseGroupsParams | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.groupIds) || !(obj.groupIds as unknown[]).every((id) => isFiniteNumber(id))) return null;
    return { groupIds: obj.groupIds as number[] };
}

/** Regions arrive expanded: the merge by `startLine` in the editor restores `isCollapsed`. */
export function wireToCoreFoldingRegions(wire: readonly WireFoldingRange[]): IFoldingRegion[] {
    const regions: IFoldingRegion[] = [];
    for (const range of wire) {
        const start = Math.max(0, Math.floor(range.start));
        const end = Math.floor(range.end);
        if (end <= start) continue;
        regions.push(createFoldingRegion(start, end, false));
    }
    return regions;
}

function isWireLanguageFeatureKind(value: unknown): value is WireLanguageFeatureKind {
    return (WIRE_LANGUAGE_FEATURE_KINDS as readonly unknown[]).includes(value);
}

/** Validates one filter: fields of a foreign type are dropped rather than failing the whole selector. */
function parseWireLanguageFilter(raw: unknown): IWireLanguageFilter | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    const pattern = obj.pattern;
    let wirePattern: IWireLanguageFilter["pattern"];
    if (typeof pattern === "string") {
        wirePattern = pattern;
    } else if (typeof pattern === "object" && pattern !== null) {
        const relative = pattern as Record<string, unknown>;
        if (typeof relative.base === "string" && typeof relative.pattern === "string") {
            wirePattern = { base: relative.base, pattern: relative.pattern };
        }
    }
    return {
        ...(typeof obj.language === "string" ? { language: obj.language } : {}),
        ...(typeof obj.scheme === "string" ? { scheme: obj.scheme } : {}),
        ...(wirePattern === undefined ? {} : { pattern: wirePattern }),
        ...(typeof obj.notebookType === "string" ? { notebookType: obj.notebookType } : {}),
        ...(obj.exclusive === true ? { exclusive: true } : {}),
    };
}

function isWireHandle(value: unknown): value is number {
    return Number.isInteger(value);
}

/** Sections aren't validated: the garbage-tolerant `resolveLanguageConfiguration` unpacks them. */
export function parseWireLanguageConfiguration(raw: unknown): IWireLanguageConfiguration | null {
    const p = raw as Partial<Record<keyof IWireLanguageConfiguration, unknown>> | null | undefined;
    const configuration = p?.configuration;
    if (!isWireHandle(p?.handle) || typeof p.languageId !== "string") return null;
    if (typeof configuration !== "object" || configuration === null || Array.isArray(configuration)) return null;
    return { handle: p.handle, languageId: p.languageId, configuration };
}

export function parseWireWorkspaceSymbolProviderRegistration(
    raw: unknown,
): IWireWorkspaceSymbolProviderRegistration | null {
    const p = raw as Partial<Record<keyof IWireWorkspaceSymbolProviderRegistration, unknown>> | null | undefined;
    if (!isWireHandle(p?.handle) || typeof p.supportsResolve !== "boolean") return null;
    return { handle: p.handle, supportsResolve: p.supportsResolve };
}

export function parseWireLanguageProviderRegistration(raw: unknown): IWireLanguageProviderRegistration | null {
    // The handle check below filters primitives: their fields read as undefined.
    if (raw === null || raw === undefined) return null;
    const obj = raw as Record<string, unknown>;
    if (!isWireHandle(obj.handle) || !isWireLanguageFeatureKind(obj.kind) || !Array.isArray(obj.selector)) {
        return null;
    }
    return {
        handle: obj.handle,
        kind: obj.kind,
        selector: parseWireSelector(obj.selector),
        ...(Array.isArray(obj.triggerCharacters)
            ? { triggerCharacters: readWireCharacters(obj.triggerCharacters) }
            : {}),
        ...(Array.isArray(obj.retriggerCharacters)
            ? { retriggerCharacters: readWireCharacters(obj.retriggerCharacters) }
            : {}),
        ...(Array.isArray(obj.providedCodeActionKinds)
            ? { providedCodeActionKinds: readWireCharacters(obj.providedCodeActionKinds) }
            : {}),
        ...(Array.isArray(obj.copyMimeTypes) ? { copyMimeTypes: readWireCharacters(obj.copyMimeTypes) } : {}),
        ...(Array.isArray(obj.pasteMimeTypes) ? { pasteMimeTypes: readWireCharacters(obj.pasteMimeTypes) } : {}),
        ...(Array.isArray(obj.providedPasteEditKinds)
            ? { providedPasteEditKinds: readWireCharacters(obj.providedPasteEditKinds) }
            : {}),
        ...readWireLegend(obj.legend),
        ...(obj.hasOnDidChange === true ? { hasOnDidChange: true } : {}),
        ...(obj.hasResolve === true ? { hasResolve: true } : {}),
        ...(obj.supportRanges === true ? { supportRanges: true } : {}),
        ...(typeof obj.extensionId === "string" ? { extensionId: obj.extensionId } : {}),
    };
}

/**
 * The index in `tokenTypes` and the bit in `tokenModifiers` are positional: a non-string element becomes an empty
 * string instead of being dropped.
 */
function readWireLegend(raw: unknown): { legend?: IWireSemanticTokensLegend } {
    if (raw === null || typeof raw !== "object") return {};
    const { tokenTypes, tokenModifiers } = raw as Record<string, unknown>;
    const strings = (list: unknown): string[] =>
        Array.isArray(list) ? list.map((item: unknown) => (typeof item === "string" ? item : "")) : [];
    return { legend: { tokenTypes: strings(tokenTypes), tokenModifiers: strings(tokenModifiers) } };
}

function parseWireSelector(raw: readonly unknown[]): IWireLanguageFilter[] {
    const selector: IWireLanguageFilter[] = [];
    for (const item of raw) {
        const filter = parseWireLanguageFilter(item);
        if (filter !== null) selector.push(filter);
    }
    return selector;
}

/** An unknown severity reads as Information, a command without a string id is dropped. */
export function parseWireLanguageStatusItem(raw: unknown): IWireLanguageStatusItem | null {
    // The handle check filters primitives too: their fields read as undefined.
    const p = raw as Record<string, unknown> | null | undefined;
    if (!isWireHandle(p?.handle) || typeof p.id !== "string" || !Array.isArray(p.selector)) return null;
    const command = parseWireLanguageStatusCommand(p.command);
    return {
        handle: p.handle,
        id: p.id,
        source: typeof p.source === "string" ? p.source : "",
        selector: parseWireSelector(p.selector),
        text: typeof p.text === "string" ? p.text : "",
        severity: p.severity === 1 || p.severity === 2 ? (p.severity as WireLanguageStatusSeverity) : 0,
        busy: p.busy === true,
        ...(typeof p.name === "string" ? { name: p.name } : {}),
        ...(typeof p.detail === "string" && p.detail !== "" ? { detail: p.detail } : {}),
        ...(command === null ? {} : { command }),
    };
}

function parseWireLanguageStatusCommand(raw: unknown): IWireLanguageStatusCommand | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.command !== "string" || p.command === "") return null;
    return {
        command: p.command,
        title: typeof p.title === "string" ? p.title : "",
        ...(typeof p.tooltip === "string" ? { tooltip: p.tooltip } : {}),
        ...(Array.isArray(p.arguments) ? { arguments: p.arguments as readonly unknown[] } : {}),
    };
}

export function parseWireProviderHandle(raw: unknown): IWireProviderHandle | null {
    const handle = (raw as Record<string, unknown> | null | undefined)?.handle;
    return isWireHandle(handle) ? { handle } : null;
}

/**
 * The response id goes as a string in `resultId`: the core returns it as `previousResultId` (like upstream
 * `MainThreadDocumentSemanticTokensProvider`).
 */
export function wireToCoreSemanticTokens(
    result: WireSemanticTokensResult | null,
): ISemanticTokens | ISemanticTokensEdits | null {
    if (result === null) return null;
    const resultId = String(result.id);
    if (result.type === "full") return { resultId, data: new Uint32Array(result.data) };
    return {
        resultId,
        edits: result.deltas.map((edit) => ({
            start: edit.start,
            deleteCount: edit.deleteCount,
            data: edit.data === undefined ? undefined : new Uint32Array(edit.data),
        })),
    };
}

function parseWireCacheId(raw: unknown): WireCodeLensCacheId | null {
    if (!Array.isArray(raw) || raw.length !== 2 || !raw.every(isFiniteNumber)) return null;
    return [raw[0], raw[1]];
}

function wireToCoreInlayHint(raw: unknown): IExtensionInlayHint | null {
    const hint = (raw ?? {}) as Record<string, unknown>;
    const cacheId = parseWireCacheId(hint.cacheId);
    const position = (hint.position ?? {}) as Record<string, unknown>;
    if (cacheId === null || !isFiniteNumber(position.line) || !isFiniteNumber(position.character)) return null;
    if (hint.kind !== undefined && hint.kind !== 1 && hint.kind !== 2) return null;
    const details = wireToCoreInlayHintDetails(raw);
    if (details === null) return null;
    return {
        cacheId,
        position: { line: position.line, character: position.character },
        ...details,
        ...(hint.kind === undefined ? {} : { kind: hint.kind as InlayHintKind }),
        ...(hint.paddingLeft === true ? { paddingLeft: true } : {}),
        ...(hint.paddingRight === true ? { paddingRight: true } : {}),
    };
}

function wireToCoreInlayHintLabelPart(raw: unknown): InlayHintLabelPart | null {
    const part = (raw ?? {}) as Record<string, unknown>;
    if (typeof part.value !== "string") return null;
    const location = (part.location ?? {}) as Record<string, unknown>;
    const range = parseRange(location.range);
    const command = wireCodeLensCommand(part.command);
    return {
        label: part.value,
        ...tooltipField(part.tooltip),
        ...(typeof location.uri === "string" && range !== null ? { location: { uri: location.uri, range } } : {}),
        ...(command === null ? {} : { command }),
    };
}

/** A broken part costs the whole label: the command of a part runs by its index. */
function wireToCoreInlayHintLabel(raw: unknown): InlayHint["label"] | null {
    if (typeof raw === "string") return raw;
    if (!Array.isArray(raw)) return null;
    const parts = raw.map(wireToCoreInlayHintLabelPart);
    return parts.every((part) => part !== null) ? parts : null;
}

/** `null` — nothing to merge into a hint: no reply, or a broken label. The part's `value` is the core's `label`. */
export function wireToCoreInlayHintDetails(raw: unknown): InlayHintDetails | null {
    const details = (raw ?? {}) as Record<string, unknown>;
    const label = wireToCoreInlayHintLabel(details.label);
    if (label === null) return null;
    return {
        label,
        ...tooltipField(details.tooltip),
        ...(Array.isArray(details.textEdits) ? { textEdits: parseWireEditorEdits(details.textEdits) } : {}),
    };
}

/** A broken hint is dropped, not the whole answer. */
export function wireToCoreInlayHints(wire: readonly unknown[]): IExtensionInlayHint[] {
    return wire.map(wireToCoreInlayHint).filter((hint) => hint !== null);
}

function wireCodeLensCommand(raw: unknown): IWireCodeLensCommand | null {
    const command = (raw ?? {}) as Record<string, unknown>;
    if (typeof command.id !== "string" || typeof command.title !== "string") return null;
    return {
        id: command.id,
        title: command.title,
        ...(typeof command.tooltip === "string" ? { tooltip: command.tooltip } : {}),
    };
}

/** `null` — a lens that has no address or range. A broken command leaves a lens that waits for a resolve. */
export function parseWireCodeLens(raw: unknown): IWireCodeLens | null {
    const lens = (raw ?? {}) as Record<string, unknown>;
    const cacheId = parseWireCacheId(lens.cacheId);
    const range = parseRange(lens.range);
    if (cacheId === null || range === null) return null;
    const command = wireCodeLensCommand(lens.command);
    return {
        cacheId,
        range,
        ...(command === null ? {} : { command }),
    };
}

/** A broken lens is dropped, not the whole answer. */
export function parseWireCodeLensList(wire: IWireCodeLensList): IWireCodeLensList {
    return {
        cacheId: wire.cacheId,
        lenses: wire.lenses.map((lens) => parseWireCodeLens(lens)).filter((lens) => lens !== null),
    };
}

function readWireCharacters(raw: readonly unknown[]): string[] {
    return raw.filter((item): item is string => typeof item === "string" && item !== "");
}

export function parseWireLanguageProviderUnregistration(raw: unknown): IWireLanguageProviderUnregistration | null {
    const handle = (raw as Record<string, unknown> | null | undefined)?.handle;
    return isWireHandle(handle) ? { handle } : null;
}

/**
 * A rejection beats the name: a provider that said "not here" must not open the input
 * box because of a placeholder sent along. `null` means the core asks the next provider.
 */
export function wireToCoreRenameLocation(wire: WireRenamePrepare): ICoreRenameLocation | null {
    if (wire.rejectReason !== undefined) return { kind: "reject", reason: wire.rejectReason };
    if (wire.placeholder !== undefined) return { kind: "name", name: wire.placeholder };
    return null;
}

export function parseWireProgressStart(raw: unknown): IWireProgressStart | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    if (typeof p.title !== "string") return null;
    return {
        handle: p.handle,
        title: p.title,
        location: parseWireProgressLocation(p.location),
        cancellable: p.cancellable === true,
    };
}

/** Anything unknown is `window`, as upstream falls back for an unknown number. */
function parseWireProgressLocation(raw: unknown): WireProgressLocation {
    if (raw === "notification" || raw === "sourceControl") return raw;
    if (typeof raw === "object" && raw !== null) {
        const { viewId } = raw as { viewId?: unknown };
        if (typeof viewId === "string") return { viewId };
    }
    return "window";
}

export function parseWireProgressReport(raw: unknown): IWireProgressReport | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    return {
        handle: p.handle,
        ...(typeof p.message === "string" ? { message: p.message } : {}),
        ...(isFiniteNumber(p.increment) ? { increment: p.increment } : {}),
    };
}

export function parseWireProgressEnd(raw: unknown): IWireProgressEnd | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    return { handle: p.handle };
}

export function parseWireStatusBarItem(raw: unknown): IWireStatusBarItem | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    if (typeof p.id !== "string" || p.id === "") return null;
    if (p.alignment !== "left" && p.alignment !== "right") return null;
    if (typeof p.text !== "string") return null;
    return {
        handle: p.handle,
        id: p.id,
        alignment: p.alignment,
        text: p.text,
        ...(isFiniteNumber(p.priority) ? { priority: p.priority } : {}),
        ...(typeof p.name === "string" && p.name !== "" ? { name: p.name } : {}),
        ...(typeof p.command === "string" && p.command !== "" ? { command: p.command } : {}),
        ...(Array.isArray(p.arguments) ? { arguments: p.arguments as readonly unknown[] } : {}),
        ...colorField(p.color),
        ...backgroundColorField(p.backgroundColor),
        ...tooltipField(p.tooltip),
    };
}

/** Only `{ $themeColor }`, as upstream's `ThemeColor`; which ids the bar honors is the adapter's call. */
function backgroundColorField(raw: unknown): { backgroundColor?: SerializedColor } {
    const id = themeColorIdOf(raw);
    return id === undefined ? {} : { backgroundColor: { $themeColor: id } };
}

/** A CSS string or `{ $themeColor }`; anything else is no color, the item lives on. */
function colorField(raw: unknown): { color?: SerializedColor } {
    if (typeof raw === "string") return { color: raw };
    const id = themeColorIdOf(raw);
    return id === undefined ? {} : { color: { $themeColor: id } };
}

export function parseWireStatusBarItemDispose(raw: unknown): IWireStatusBarItemDispose | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    return { handle: p.handle };
}

function parseWireTerminalRef(raw: unknown): IWireTerminalRef | null {
    const p = raw as TerminalEnvelope;
    if (isFiniteNumber(p?.id)) return { id: p.id };
    if (isFiniteNumber(p?.extHostId)) return { extHostId: p.extHostId };
    return null;
}

type TerminalEnvelope = Readonly<Record<string, unknown>> | null | undefined;

/** Empty strings mean "not set". */
export function parseWireTerminalCreate(raw: unknown): IWireTerminalCreate | null {
    const p = raw as TerminalEnvelope;
    if (!isFiniteNumber(p?.extHostId)) return null;
    // Extension pty: there is no process on our side, so shell options don't apply.
    const location = parseWireTerminalLocation(p.location);
    if (p.pty === true) {
        return {
            extHostId: p.extHostId,
            pty: true,
            ...(typeof p.name === "string" && p.name !== "" ? { name: p.name } : {}),
            ...appearanceOf(p),
            ...(location !== undefined ? { location } : {}),
            ...nonceOf(p),
        };
    }
    const shellArgs = parseWireShellArgs(p.shellArgs);
    const env = parseWireStringRecord(p.env);
    return {
        extHostId: p.extHostId,
        ...(typeof p.name === "string" && p.name !== "" ? { name: p.name } : {}),
        ...(typeof p.shellPath === "string" && p.shellPath !== "" ? { shellPath: p.shellPath } : {}),
        ...(shellArgs !== undefined ? { shellArgs } : {}),
        ...(typeof p.cwd === "string" && p.cwd !== "" ? { cwd: p.cwd } : {}),
        ...(env !== undefined ? { env } : {}),
        ...(p.strictEnv === true ? { strictEnv: true } : {}),
        ...(p.hideFromUser === true ? { hideFromUser: true } : {}),
        ...(typeof p.message === "string" ? { message: p.message } : {}),
        ...appearanceOf(p),
        ...(location !== undefined ? { location } : {}),
        ...nonceOf(p),
    };
}

function appearanceOf(p: NonNullable<TerminalEnvelope>): Pick<IWireTerminalCreate, "icon" | "color"> {
    const icon = parseWireThemeIcon(p.icon);
    return {
        ...(icon !== undefined ? { icon } : {}),
        ...(typeof p.color === "string" ? { color: p.color } : {}),
    };
}

function nonceOf(p: NonNullable<TerminalEnvelope>): { shellIntegrationNonce?: string } {
    return typeof p.shellIntegrationNonce === "string" ? { shellIntegrationNonce: p.shellIntegrationNonce } : {};
}

export function parseWireTerminalExecuteCommand(raw: unknown): IWireTerminalExecuteCommand | null {
    const p = raw as TerminalEnvelope;
    if (!isFiniteNumber(p?.id) || typeof p.commandLine !== "string") return null;
    return { id: p.id, commandLine: p.commandLine };
}

/** Anything unrecognized means "not set": the terminal is placed per the setting. */
function parseWireTerminalLocation(raw: unknown): IWireTerminalLocation | undefined {
    if (raw === 1 || raw === 2) return raw;
    const p = raw as TerminalEnvelope;
    if (isFiniteNumber(p?.viewColumn)) {
        return { viewColumn: p.viewColumn, ...(p.preserveFocus === true ? { preserveFocus: true } : {}) };
    }
    const parentTerminal = parseWireTerminalRef(p?.parentTerminal);
    return parentTerminal === null ? undefined : { parentTerminal };
}

export function parseWireTerminalTarget(raw: unknown): IWireTerminalTarget | null {
    const terminal = parseWireTerminalRef((raw as TerminalEnvelope)?.terminal);
    return terminal === null ? null : { terminal };
}

export function parseWireTerminalShow(raw: unknown): IWireTerminalShow | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    return { terminal: target.terminal, preserveFocus: (raw as Record<string, unknown>).preserveFocus === true };
}

export function parseWireTerminalPtyData(raw: unknown): IWireTerminalPtyData | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    const { data } = raw as Record<string, unknown>;
    return typeof data === "string" ? { terminal: target.terminal, data } : null;
}

export function parseWireTerminalPtyExit(raw: unknown): IWireTerminalPtyExit | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    const { code } = raw as Record<string, unknown>;
    return { terminal: target.terminal, ...(isFiniteNumber(code) ? { code } : {}) };
}

export function parseWireTerminalPtyName(raw: unknown): IWireTerminalPtyName | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    const { name } = raw as Record<string, unknown>;
    return typeof name === "string" ? { terminal: target.terminal, name } : null;
}

/** Anything but an integer means "not overridden": the emulator throws on a fractional size. */
export function parseWireTerminalPtyOverrideDimensions(raw: unknown): IWireTerminalPtyOverrideDimensions | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    const { cols, rows } = raw as Record<string, unknown>;
    return { terminal: target.terminal, cols: isWireHandle(cols) ? cols : 0, rows: isWireHandle(rows) ? rows : 0 };
}

export function parseWireTerminalProfileProvider(raw: unknown): IWireTerminalProfileProvider | null {
    const { id } = (raw ?? {}) as Record<string, unknown>;
    return typeof id === "string" ? { id } : null;
}

/**
 * Upstream trusts the extension; here an element is dropped unless `id`, `startIndex` and `length` are integers,
 * `startIndex >= 0` and `length >= 1` (as `vscode.TerminalLink` checks: a plain object skips its constructor).
 */
export function parseWireTerminalLinks(raw: unknown): IWireTerminalLink[] {
    if (!Array.isArray(raw)) return [];
    const links: IWireTerminalLink[] = [];
    for (const item of raw as unknown[]) {
        const { id, startIndex, length, label } = (item ?? {}) as Record<string, unknown>;
        if (!isWireHandle(id) || !isWireHandle(startIndex) || !isWireHandle(length)) continue;
        if (startIndex < 0 || length < 1) continue;
        links.push({ id, startIndex, length, ...(typeof label === "string" ? { label } : {}) });
    }
    return links;
}

export function parseWireTerminalSendText(raw: unknown): IWireTerminalSendText | null {
    const target = parseWireTerminalTarget(raw);
    if (target === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.text !== "string") return null;
    return { terminal: target.terminal, text: p.text, shouldExecute: p.shouldExecute !== false };
}

const WIRE_OUTPUT_LEVELS: readonly WireOutputLevel[] = ["trace", "debug", "info", "warn", "error"];

/** The envelope every `output.*` notification shares; `output.clear`/`output.hide` carry nothing else. */
export function parseWireOutputChannel(raw: unknown): IWireOutputChannel | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.channel !== "string" || p.channel === "") return null;
    return { channel: p.channel };
}

export function parseWireOutputRegisterLog(raw: unknown): IWireOutputRegisterLog | null {
    const target = parseWireOutputChannel(raw);
    if (target === null) return null;
    const { label, extensionId } = raw as { label?: unknown; extensionId?: unknown };
    if (typeof label !== "string" || label === "" || typeof extensionId !== "string") return null;
    return { channel: target.channel, label, extensionId };
}

export function parseWireOutputAppend(raw: unknown): IWireOutputAppend | null {
    const target = parseWireOutputChannel(raw);
    if (target === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.label !== "string" || p.label === "") return null;
    // Stryker disable next-line ConditionalExpression: `typeof p.level !== "string"` → `false` is equivalent, `includes` over a list of strings is false for any non-string anyway; the second operand (`!includes` → `false`) is killed by the test with level "fatal"
    if (typeof p.level !== "string" || !WIRE_OUTPUT_LEVELS.includes(p.level as WireOutputLevel)) return null;
    if (typeof p.value !== "string") return null;
    return { channel: target.channel, label: p.label, level: p.level as WireOutputLevel, value: p.value };
}

export function parseWireOutputWrite(raw: unknown): IWireOutputWrite | null {
    const target = parseWireOutputChannel(raw);
    if (target === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.label !== "string" || p.label === "") return null;
    if (typeof p.languageId !== "string" || p.languageId === "") return null;
    if (typeof p.value !== "string") return null;
    return { channel: target.channel, label: p.label, languageId: p.languageId, value: p.value };
}

export function parseWireOutputShow(raw: unknown): IWireOutputShow | null {
    const target = parseWireOutputChannel(raw);
    if (target === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.label !== "string" || p.label === "") return null;
    return {
        channel: target.channel,
        label: p.label,
        ...(typeof p.languageId === "string" && p.languageId !== "" ? { languageId: p.languageId } : {}),
    };
}

function parseWireMarker(raw: unknown): WireMarker | null {
    if (typeof raw !== "object" || raw === null) return null;
    const m = raw as Record<string, unknown>;
    const range = parseRange(m.range);
    if (!isFiniteNumber(m.severity) || range === null || typeof m.message !== "string") {
        return null;
    }
    return {
        severity: m.severity,
        range,
        message: m.message,
        ...(typeof m.code === "string" ? { code: m.code } : {}),
        ...(typeof m.source === "string" ? { source: m.source } : {}),
    };
}

/** Invalid markers are dropped rather than failing the publish. */
export function parseWireDiagnosticsPublish(raw: unknown): IWireDiagnosticsPublish | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.owner !== "string" || p.owner === "") return null;
    if (typeof p.resource !== "string" || p.resource === "") return null;
    if (!Array.isArray(p.markers)) return null;
    const markers: WireMarker[] = [];
    for (const item of p.markers) {
        const parsed = parseWireMarker(item);
        if (parsed !== null) markers.push(parsed);
    }
    return { owner: p.owner, resource: p.resource, markers };
}

function parseWireEditorEdit(raw: unknown): IWireEditorEdit | null {
    if (typeof raw !== "object" || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    const range = parseRange(obj.range);
    if (range === null) return null;
    if (typeof obj.text !== "string") return null;
    return { range, text: obj.text };
}

export function parseWireEditorEdits(raw: unknown): IWireEditorEdit[] {
    if (!Array.isArray(raw)) return [];
    const result: IWireEditorEdit[] = [];
    for (const item of raw) {
        const parsed = parseWireEditorEdit(item);
        if (parsed !== null) result.push(parsed);
    }
    return result;
}

/** Of a workspace edit: a `SnippetTextEdit` keeps its flags; a garbage edit is dropped, as {@link parseWireEditorEdits}. */
function parseWireWorkspaceTextEdits(raw: unknown): IWireWorkspaceTextEdit[] {
    if (!Array.isArray(raw)) return [];
    const result: IWireWorkspaceTextEdit[] = [];
    for (const item of raw) {
        const parsed = parseWireEditorEdit(item);
        if (parsed === null) continue;
        const { insertAsSnippet, keepWhitespace } = item as Record<string, unknown>;
        result.push(
            insertAsSnippet === true
                ? { ...parsed, insertAsSnippet, ...(typeof keepWhitespace === "boolean" ? { keepWhitespace } : {}) }
                : parsed,
        );
    }
    return result;
}

/**
 * A garbage operation drops the whole set: the edit applies all-or-nothing, silently losing one operation is worse
 * than an honest refusal.
 */
export function parseWireApplyWorkspaceEditParams(raw: unknown): IWireWorkspaceEditOp[] | null {
    // The same check filters primitives and `null`: they have no `ops` property.
    const list = (raw as { ops?: unknown } | null | undefined)?.ops;
    if (!Array.isArray(list)) return null;
    const result: IWireWorkspaceEditOp[] = [];
    for (const item of list) {
        const parsed = parseWireWorkspaceEditOp(item);
        if (parsed === null) return null;
        result.push(parsed);
    }
    return result;
}

function parseWireWorkspaceEditOp(raw: unknown): IWireWorkspaceEditOp | null {
    // A primitive's `kind` matches no kind, so no separate check is needed.
    if (raw === null || raw === undefined) return null;
    const obj = raw as Record<string, unknown>;
    if (obj.kind === "text") {
        if (typeof obj.resource !== "string") return null;
        const edits = parseWireWorkspaceTextEdits(obj.edits);
        const setEndOfLine = obj.setEndOfLine === 1 || obj.setEndOfLine === 2 ? obj.setEndOfLine : undefined;
        if (edits.length === 0 && setEndOfLine === undefined) return null;
        return { kind: "text", resource: obj.resource, edits, ...(setEndOfLine === undefined ? {} : { setEndOfLine }) };
    }
    if (obj.kind === "create") {
        if (typeof obj.resource !== "string") return null;
        return {
            kind: "create",
            resource: obj.resource,
            ...(typeof obj.contents === "string" ? { contents: obj.contents } : {}),
            ...(typeof obj.contentsBase64 === "string" ? { contentsBase64: obj.contentsBase64 } : {}),
            ...(typeof obj.overwrite === "boolean" ? { overwrite: obj.overwrite } : {}),
            ...(obj.ignoreIfExists === true ? { ignoreIfExists: true } : {}),
        };
    }
    if (obj.kind === "delete") {
        if (typeof obj.resource !== "string") return null;
        return {
            kind: "delete",
            resource: obj.resource,
            ...(obj.ignoreIfNotExists === true ? { ignoreIfNotExists: true } : {}),
        };
    }
    if (obj.kind === "rename") {
        if (typeof obj.from !== "string" || typeof obj.to !== "string") return null;
        return {
            kind: "rename",
            from: obj.from,
            to: obj.to,
            ...(typeof obj.overwrite === "boolean" ? { overwrite: obj.overwrite } : {}),
            ...(obj.ignoreIfExists === true ? { ignoreIfExists: true } : {}),
        };
    }
    return null;
}

/**
 * A broken element (no object, no valid range) is dropped, the rest live; `renderOptions` goes on only as an
 * object, its fields are checked where they are read; `hoverMessage` keeps only its strings.
 */
export function parseDecorationOptions(raw: unknown): IWireDecorationOptions[] {
    if (!Array.isArray(raw)) return [];
    const result: IWireDecorationOptions[] = [];
    for (const item of raw) {
        const {
            range: rawRange,
            renderOptions,
            hoverMessage: rawHover,
        } = (item ?? {}) as { range?: unknown; renderOptions?: unknown; hoverMessage?: unknown };
        const range = parseRange(rawRange);
        if (range === null) continue;
        const hoverMessage = parseWireStringArray(rawHover) ?? [];
        result.push({
            range,
            ...(typeof renderOptions === "object" && renderOptions !== null ? { renderOptions } : {}),
            ...(hoverMessage.length === 0 ? {} : { hoverMessage }),
        });
    }
    return result;
}

export function parseWireFileDecorationProvider(raw: unknown): IWireFileDecorationProvider | null {
    const p = raw as { handle?: unknown; extensionId?: unknown } | null | undefined;
    if (!isFiniteNumber(p?.handle) || typeof p.extensionId !== "string") return null;
    return { handle: p.handle, extensionId: p.extensionId };
}

export function parseWireFileDecorationProviderHandle(raw: unknown): IWireFileDecorationProviderHandle | null {
    const p = raw as { handle?: unknown } | null | undefined;
    return isFiniteNumber(p?.handle) ? { handle: p.handle } : null;
}

/** A non-string uri is dropped from the list; `null` (not a list) means every resource. */
export function parseWireFileDecorationsChanged(raw: unknown): IWireFileDecorationsChanged | null {
    const p = raw as { handle?: unknown; uris?: unknown } | null | undefined;
    if (!isFiniteNumber(p?.handle)) return null;
    const uris = Array.isArray(p.uris)
        ? (p.uris as unknown[]).filter((uri): uri is string => typeof uri === "string")
        : null;
    return { handle: p.handle, uris };
}

/** By request id; a field of a foreign type is dropped, an entry that isn't an object too. */
export function parseWireFileDecorationReply(raw: unknown): Map<number, IWireFileDecoration> {
    const result = new Map<number, IWireFileDecoration>();
    // A string or a number has no object entries: only null needs a stand-in.
    for (const [key, value] of Object.entries(raw ?? {})) {
        if (typeof value !== "object" || value === null) continue;
        const d = value as { propagate?: unknown; tooltip?: unknown; badge?: unknown; colorId?: unknown };
        result.set(Number(key), {
            ...(typeof d.propagate === "boolean" ? { propagate: d.propagate } : {}),
            ...(typeof d.tooltip === "string" ? { tooltip: d.tooltip } : {}),
            ...(typeof d.badge === "string" ? { badge: d.badge } : {}),
            ...(typeof d.colorId === "string" ? { colorId: d.colorId } : {}),
        });
    }
    return result;
}

/** `null` when the resource doesn't exist; throws on a foreign shape. */
export function parseWireFileStat(raw: unknown): IStat | null {
    if (raw === null) return null;
    if (typeof raw !== "object") throw new Error("workspace.fs.stat: result must be an object");
    const { type, mtime, size, permissions } = raw as {
        type?: unknown;
        mtime?: unknown;
        size?: unknown;
        permissions?: unknown;
    };
    if (!isFiniteNumber(type) || !isFiniteNumber(mtime) || !isFiniteNumber(size)) {
        throw new Error("workspace.fs.stat: type, mtime and size must be numbers");
    }
    // Any other value is dropped, as a foreign field elsewhere: the file stays writable.
    return { type, mtime, size, ...(permissions === FilePermission.Readonly ? { permissions } : {}) };
}

export function parseWireReadFileResult(raw: unknown): Uint8Array {
    if (typeof raw !== "object" || raw === null) throw new Error("workspace.fs.readFile: result must be an object");
    const content = (raw as { content?: unknown }).content;
    if (typeof content !== "string") throw new Error("workspace.fs.readFile: content must be a base64 string");
    return new Uint8Array(Buffer.from(content, "base64"));
}

/** Throws on a foreign response: the core needs to tell "the provider said no" (`null`) from "the channel broke". */
export function parseWireTextContentResult(raw: unknown): string | null {
    if (typeof raw !== "object" || raw === null) {
        throw new Error("workspace.provideTextDocumentContent: result must be an object");
    }
    const content = (raw as { content?: unknown }).content;
    if (content === null || content === undefined) return null;
    if (typeof content !== "string") {
        throw new Error("workspace.provideTextDocumentContent: content must be a string or null");
    }
    return content;
}

export function parseWireSchemes(raw: unknown): string[] {
    const schemes = (raw as { schemes?: unknown } | null)?.schemes;
    if (!Array.isArray(schemes)) return [];
    return schemes.filter((s): s is string => typeof s === "string");
}

/**
 * Without the `readonly` field (old subprocess) all are read-only: writing to a provider that didn't ask for it is
 * worse than refusing.
 */
export function parseWireFileSystemSchemes(raw: unknown): { schemes: string[]; readonly: string[] } {
    const schemes = parseWireSchemes(raw);
    const field = (raw as { readonly?: unknown } | null)?.readonly;
    if (!Array.isArray(field)) return { schemes, readonly: schemes };
    return { schemes, readonly: schemes.filter((scheme) => field.includes(scheme)) };
}

export function parseWireSetEnvironmentVariableCollection(raw: unknown): {
    extensionId: string;
    persistent: boolean;
    collection: [string, IEnvironmentVariableMutator][];
    description: [string, IEnvironmentVariableCollectionDescription][];
} | null {
    // The id check filters primitives: their fields read as undefined.
    const { extensionId, persistent, collection, description } = (raw ?? {}) as Record<string, unknown>;
    if (typeof extensionId !== "string" || extensionId === "") return null;
    return {
        extensionId,
        persistent: persistent !== false,
        collection: parseWireEnvironmentVariableEntries(collection),
        description: parseWireEnvironmentDescriptions(description),
    };
}

export function parseWireUriHandlerRegistration(raw: unknown): string | null {
    const extensionId = (raw as { extensionId?: unknown } | null)?.extensionId;
    return typeof extensionId === "string" && extensionId !== "" ? extensionId : null;
}

export function parseWireWatcherCreate(raw: unknown): IWireWatcherCreate | null {
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as {
        id?: unknown;
        base?: unknown;
        pattern?: unknown;
        ignoreCreateEvents?: unknown;
        ignoreChangeEvents?: unknown;
        ignoreDeleteEvents?: unknown;
    };
    // Stryker disable next-line ConditionalExpression: `typeof p.id !== "number"` → `false` is equivalent, `Number.isInteger` is false for any non-number; the second operand (`!isInteger` → `false`) is killed by the test with id 1.5
    if (typeof p.id !== "number" || !Number.isInteger(p.id)) return null;
    if (typeof p.base !== "string" || p.base === "") return null;
    if (typeof p.pattern !== "string") return null;
    return {
        id: p.id,
        base: p.base,
        pattern: p.pattern,
        ignoreCreateEvents: p.ignoreCreateEvents === true,
        ignoreChangeEvents: p.ignoreChangeEvents === true,
        ignoreDeleteEvents: p.ignoreDeleteEvents === true,
    };
}

export function parseWireWatcherDispose(raw: unknown): number | null {
    if (typeof raw !== "object" || raw === null) return null;
    const { id } = raw as { id?: unknown };
    // Stryker disable next-line ConditionalExpression: `typeof id === "number"` → `true` is equivalent, `Number.isInteger` is false for any non-number; the second operand (`isInteger` → `true`) is killed by the test with id 1.5
    return typeof id === "number" && Number.isInteger(id) ? id : null;
}

function optionalWireString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

export function parseWireInputBoxRequest(raw: unknown): IWireInputBoxRequest | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    return {
        handle: p.handle,
        title: optionalWireString(p.title),
        prompt: optionalWireString(p.prompt),
        placeHolder: optionalWireString(p.placeHolder),
        value: optionalWireString(p.value),
        valueSelection: wireValueSelection(p.valueSelection) ?? undefined,
        password: p.password === true,
        ignoreFocusOut: optionalWireBoolean(p.ignoreFocusOut),
        validates: p.validates === true,
    };
}

export function parseWireQuickPickRequest(raw: unknown): IWireQuickPickRequest | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    if (!Array.isArray(p.items)) return null;
    const items: IWireQuickPickItem[] = [];
    for (const entry of p.items) {
        if (typeof entry !== "object" || entry === null) continue;
        const it = entry as Record<string, unknown>;
        // An item without a label has nothing to show, but it can't be dropped silently:
        // the response is addressed by index in THIS array, and a gap would shift the rest.
        items.push(parseWireQuickPickItem(it));
    }
    const canPickMany = p.canPickMany === true;
    const picked = Array.isArray(p.picked)
        ? p.picked.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < items.length)
        : [];
    return {
        handle: p.handle,
        title: optionalWireString(p.title),
        placeHolder: optionalWireString(p.placeHolder),
        prompt: optionalWireString(p.prompt),
        matchOnDescription: p.matchOnDescription === true,
        matchOnDetail: p.matchOnDetail === true,
        canPickMany,
        ignoreFocusOut: optionalWireBoolean(p.ignoreFocusOut),
        items,
        // Preselection makes no sense without multi-select, so clear it here
        // so that downstream code doesn't have to remember this pair.
        picked: canPickMany ? picked : [],
        ...(p.itemsPending === true ? { itemsPending: true } : {}),
    };
}

/** A multi-select's preselection travels here; for a single pick the extension sends an empty one. */
export function parseWireQuickPickItems(raw: unknown): IWireQuickPickItems | null {
    const request = parseWireQuickPickRequest({ ...(raw as object | null), canPickMany: true });
    return request === null ? null : { handle: request.handle, items: request.items, picked: request.picked };
}

export function parseWireQuickInputCancel(raw: unknown): number | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const { handle } = raw as { handle?: unknown };
    return isFiniteNumber(handle) ? handle : null;
}

/** A string, `null` ("cleared") or a missing field ("untouched"). */
function nullableWireString(value: unknown): string | null | undefined {
    if (value === null) return null;
    return typeof value === "string" ? value : undefined;
}

/** A number, `null` ("cleared") or a missing field ("untouched"). */
function nullableWireNumber(value: unknown): number | null | undefined {
    if (value === null) return null;
    return isFiniteNumber(value) ? value : undefined;
}

function optionalWireBoolean(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
}

function optionalWireHandles(value: unknown): number[] | undefined {
    if (!Array.isArray(value)) return undefined;
    return value.filter((i): i is number => Number.isInteger(i) && i >= 0);
}

/** A `[start, end)` pair, `null` ("cleared") or a missing field ("untouched"). */
function wireValueSelection(value: unknown): readonly [number, number] | null | undefined {
    if (value === null) return null;
    if (!Array.isArray(value) || value.length !== 2) return undefined;
    const [start, end] = value as unknown[];
    return isFiniteNumber(start) && isFiniteNumber(end) ? [start, end] : undefined;
}

/** A field of a foreign type reads as "untouched": a diff of one property must not fail the whole update. */
export function parseWireQuickPickUpdate(raw: unknown): IWireQuickPickUpdate | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isFiniteNumber(p.handle)) return null;
    const fields: Record<string, unknown> = {
        handle: p.handle,
        inputBox: optionalWireBoolean(p.inputBox),
        visible: optionalWireBoolean(p.visible),
        title: nullableWireString(p.title),
        step: nullableWireNumber(p.step),
        totalSteps: nullableWireNumber(p.totalSteps),
        placeholder: nullableWireString(p.placeholder),
        prompt: nullableWireString(p.prompt),
        value: optionalWireString(p.value),
        valueSelection: wireValueSelection(p.valueSelection),
        password: optionalWireBoolean(p.password),
        ignoreFocusOut: optionalWireBoolean(p.ignoreFocusOut),
        enabled: optionalWireBoolean(p.enabled),
        busy: optionalWireBoolean(p.busy),
        validationMessage: "validationMessage" in p ? parseWireValidationMessage(p.validationMessage) : undefined,
        buttons: Array.isArray(p.buttons) ? parseWireQuickInputButtons(p.buttons) : undefined,
        canSelectMany: optionalWireBoolean(p.canSelectMany),
        matchOnDescription: optionalWireBoolean(p.matchOnDescription),
        matchOnDetail: optionalWireBoolean(p.matchOnDetail),
        keepScrollPosition: optionalWireBoolean(p.keepScrollPosition),
        items: Array.isArray(p.items) ? parseWireQuickPickSessionItems(p.items) : undefined,
        activeItems: optionalWireHandles(p.activeItems),
        selectedItems: optionalWireHandles(p.selectedItems),
    };
    // "Untouched" is the ABSENCE of the key: the consumer applies the diff via `in`.
    const present = Object.entries(fields).filter(([, value]) => value !== undefined);
    return Object.fromEntries(present) as unknown as IWireQuickPickUpdate;
}

function parseWireQuickInputButtons(raw: readonly unknown[]): IWireQuickInputButton[] {
    return raw.flatMap((entry) => {
        const { handle, icon, tooltip, location, checked } = (entry ?? {}) as Record<string, unknown>;
        // A button is addressed by handle: without one a click has nowhere to go.
        if (!isWireHandle(handle)) return [];
        return [
            {
                handle,
                icon: optionalWireString(icon),
                tooltip: optionalWireString(tooltip),
                location: isFiniteNumber(location) ? location : undefined,
                checked: optionalWireBoolean(checked),
            },
        ];
    });
}

function parseWireQuickPickSessionItems(raw: readonly unknown[]): IWireQuickPickSessionItem[] {
    const items: IWireQuickPickSessionItem[] = [];
    for (const entry of raw) {
        const it = entry as Record<string, unknown> | null | undefined;
        // An item is addressed by handle, not position: without one it's safe to drop.
        if (!Number.isInteger(it?.handle)) continue;
        const item = entry as Record<string, unknown>;
        items.push({
            handle: item.handle as number,
            ...parseWireQuickPickItem(item),
            ...(Array.isArray(item.buttons) ? { buttons: parseWireQuickInputButtons(item.buttons) } : {}),
        });
    }
    return items;
}

function parseWireQuickPickItem(item: Record<string, unknown>): IWireQuickPickItem {
    return {
        label: typeof item.label === "string" ? item.label : "",
        description: optionalWireString(item.description),
        detail: optionalWireString(item.detail),
        alwaysShow: item.alwaysShow === true,
        icon: parseWireThemeIcon(item.icon),
        resourceUri: optionalWireString(item.resourceUri),
        ...separatorLabelField(item.separatorLabel),
    };
}

/** Only a string starts a group (`""` is a group without a label); a field of another type is dropped. */
function separatorLabelField(value: unknown): { readonly separatorLabel?: string } {
    return typeof value === "string" ? { separatorLabel: value } : {};
}

export function parseWireQuickPickDispose(raw: unknown): number | null {
    return parseWireQuickInputCancel(raw);
}

/** `null` means the value is fine, including when the extension answered with garbage or silence. */
export function parseWireValidationMessage(raw: unknown): IWireValidationMessage | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as { message?: unknown; severity?: unknown };
    if (typeof p.message !== "string") return null;
    const severity: WireValidationSeverity = p.severity === "warning" || p.severity === "info" ? p.severity : "error";
    return { message: p.message, severity };
}

export function parseWireShowMessageRequest(raw: unknown): IWireShowMessageRequest | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the check below filters a non-object anyway (it lacks the required field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.message !== "string") return null;
    return {
        severity: parseWireMessageSeverity(p.severity),
        message: p.message,
        detail: optionalWireString(p.detail),
        modal: p.modal === true,
        items: parseWireMessageItems(p.items),
    };
}

/**
 * A button without a title stays empty: the response is addressed by index in this array, a gap would shift the
 * rest.
 */
function parseWireMessageItems(raw: unknown): IWireMessageItem[] {
    if (!Array.isArray(raw)) return [];
    const items: IWireMessageItem[] = [];
    for (const entry of raw) {
        const it = (entry ?? {}) as { title?: unknown; isCloseAffordance?: unknown };
        items.push({
            title: typeof it.title === "string" ? it.title : "",
            isCloseAffordance: it.isCloseAffordance === true,
        });
    }
    return items;
}

function parseWireMessageSeverity(raw: unknown): WireMessageSeverity {
    return raw === "error" || raw === "warn" ? raw : "info";
}

/** An empty string is a legitimate secret: only the value's type is checked. */
export function parseWireSecretWrite(raw: unknown): IWireSecretWrite | null {
    const ref = parseWireSecretRef(raw);
    if (ref === null) return null;
    const { value } = raw as { value?: unknown };
    if (typeof value !== "string") return null;
    return { ...ref, value };
}

export function parseWireSecretKeysRequest(raw: unknown): string | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the field check below filters a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const { extensionId } = raw as { extensionId?: unknown };
    return typeof extensionId === "string" && extensionId !== "" ? extensionId : null;
}

export function parseWireMementoUpdate(raw: unknown): IWireMementoUpdate | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the field checks below filter a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const { extensionId, shared, value } = raw as { extensionId?: unknown; shared?: unknown; value?: unknown };
    if (typeof extensionId !== "string" || extensionId === "") return null;
    if (typeof shared !== "boolean") return null;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return { extensionId, shared, value: value as Record<string, unknown> };
}

const WIRE_CONFIGURATION_TARGETS: readonly unknown[] = [
    "user",
    "workspace",
    "workspaceFolder",
] satisfies readonly WireConfigurationTarget[];

/** A missing `value` field removes the key. */
export function parseWireConfigurationUpdate(raw: unknown): IWireConfigurationUpdate | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast exit; the key check below filters a non-object anyway
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as Partial<Record<keyof IWireConfigurationUpdate, unknown>>;
    if (typeof p.key !== "string" || p.key === "") return null;
    if (p.target !== undefined && !WIRE_CONFIGURATION_TARGETS.includes(p.target)) return null;
    if (p.resource !== undefined && typeof p.resource !== "string") return null;
    if (p.languageId !== undefined && typeof p.languageId !== "string") return null;
    if (p.overrideInLanguage !== undefined && typeof p.overrideInLanguage !== "boolean") return null;
    return {
        key: p.key,
        ...(p.value !== undefined ? { value: p.value } : {}),
        ...(p.target !== undefined ? { target: p.target as WireConfigurationTarget } : {}),
        ...(p.resource !== undefined ? { resource: p.resource } : {}),
        ...(p.languageId !== undefined ? { languageId: p.languageId } : {}),
        ...(p.overrideInLanguage !== undefined ? { overrideInLanguage: p.overrideInLanguage } : {}),
    };
}

type TaskEnvelope = Readonly<Record<string, unknown>> | null | undefined;

function parseTaskEnv(raw: unknown): Record<string, string> | undefined {
    const record = parseWireStringRecord(raw);
    if (record === undefined) return undefined;
    return Object.fromEntries(Object.entries(record).filter((entry): entry is [string, string] => entry[1] !== null));
}

function parseQuotedString(raw: unknown): string | IWireShellQuotedString | undefined {
    if (typeof raw === "string") return raw;
    const p = raw as TaskEnvelope;
    if (typeof p?.value !== "string" || !isFiniteNumber(p.quoting)) return undefined;
    return { value: p.value, quoting: p.quoting };
}

function parseShellQuoting(raw: unknown): IWireShellQuotingOptions | undefined {
    const p = raw as TaskEnvelope;
    if (p === null || typeof p !== "object") return undefined;
    const escape = p.escape as TaskEnvelope | string;
    return {
        ...(typeof escape === "string" ? { escape } : {}),
        ...(typeof escape === "object" &&
        escape !== null &&
        typeof escape.escapeChar === "string" &&
        typeof escape.charsToEscape === "string"
            ? { escape: { escapeChar: escape.escapeChar, charsToEscape: escape.charsToEscape } }
            : {}),
        ...(typeof p.strong === "string" ? { strong: p.strong } : {}),
        ...(typeof p.weak === "string" ? { weak: p.weak } : {}),
    };
}

function parseTaskExecution(raw: unknown): WireTaskExecutionKind | undefined {
    const p = raw as TaskEnvelope;
    if (p?.customExecution === "customExecution") return { customExecution: "customExecution" };
    const options = p?.options as TaskEnvelope;
    const cwd = typeof options?.cwd === "string" ? { cwd: options.cwd } : {};
    const env = parseTaskEnv(options?.env);
    const common = { ...cwd, ...(env !== undefined ? { env } : {}) };
    if (typeof p?.process === "string") {
        return {
            process: p.process,
            args: parseWireStringArray(p.args) ?? [],
            ...(options !== undefined && options !== null ? { options: common } : {}),
        };
    }
    const commandLine = typeof p?.commandLine === "string" ? p.commandLine : undefined;
    const command = parseQuotedString(p?.command);
    if (commandLine === undefined && command === undefined) return undefined;
    const shellArgs = parseWireStringArray(options?.shellArgs);
    const shellQuoting = parseShellQuoting(options?.shellQuoting);
    const shellOptions = {
        ...common,
        ...(typeof options?.executable === "string" ? { executable: options.executable } : {}),
        ...(shellArgs !== undefined ? { shellArgs } : {}),
        ...(shellQuoting !== undefined ? { shellQuoting } : {}),
    };
    // Stryker disable next-line OptionalChaining: equivalent; without `p` we can't get here (neither commandLine nor command means an exit above); `?.` is for the type
    const args = Array.isArray(p?.args)
        ? (p.args as readonly unknown[]).map(parseQuotedString).filter((a) => a !== undefined)
        : undefined;
    return {
        ...(commandLine !== undefined ? { commandLine } : {}),
        ...(command !== undefined ? { command } : {}),
        ...(args !== undefined ? { args } : {}),
        ...(options !== undefined && options !== null ? { options: shellOptions } : {}),
    };
}

function parseTaskPresentation(raw: unknown): IWireTaskPresentation | undefined {
    const p = raw as TaskEnvelope;
    if (p === null || typeof p !== "object") return undefined;
    const out: Record<string, unknown> = {};
    for (const key of ["reveal", "panel"] as const) if (isFiniteNumber(p[key])) out[key] = p[key];
    for (const key of ["echo", "focus", "showReuseMessage", "clear", "close"] as const) {
        if (typeof p[key] === "boolean") out[key] = p[key];
    }
    if (typeof p.group === "string") out.group = p.group;
    return out as IWireTaskPresentation;
}

/** `null` without a name, a typed definition or a source; broken optional fields are dropped. */
export function parseWireTaskFromSubprocess(raw: unknown): IWireTask | null {
    const p = raw as TaskEnvelope;
    const definition = p?.definition as TaskEnvelope;
    const source = p?.source as TaskEnvelope;
    if (typeof p?.name !== "string" || typeof definition?.type !== "string") return null;
    if (typeof source?.label !== "string" || typeof source.extensionId !== "string") return null;
    const scopeFolder = (source.scope as TaskEnvelope)?.folder;
    const scope = isFiniteNumber(source.scope)
        ? source.scope
        : typeof scopeFolder === "string"
          ? { folder: scopeFolder }
          : null;
    if (scope === null) return null;
    const group = p.group as TaskEnvelope;
    const presentationOptions = parseTaskPresentation(p.presentationOptions);
    const runOptions = p.runOptions as TaskEnvelope;
    return {
        ...(typeof p.id === "string" ? { id: p.id } : {}),
        name: p.name,
        execution: parseTaskExecution(p.execution),
        definition: definition as IWireTaskDefinition,
        isBackground: p.isBackground === true,
        source: { label: source.label, extensionId: source.extensionId, scope },
        ...(typeof group?.id === "string"
            ? {
                  group: {
                      id: group.id,
                      ...(typeof group.isDefault === "boolean" ? { isDefault: group.isDefault } : {}),
                  },
              }
            : {}),
        ...(typeof p.detail === "string" ? { detail: p.detail } : {}),
        ...(presentationOptions !== undefined ? { presentationOptions } : {}),
        problemMatchers: parseWireStringArray(p.problemMatchers) ?? [],
        hasDefinedMatchers: p.hasDefinedMatchers === true,
        ...(typeof runOptions?.reevaluateOnRerun === "boolean"
            ? { runOptions: { reevaluateOnRerun: runOptions.reevaluateOnRerun } }
            : {}),
    };
}

export function parseWireTasksFromSubprocess(raw: unknown): IWireTask[] {
    if (!Array.isArray(raw)) return [];
    return (raw as readonly unknown[])
        .map(parseWireTaskFromSubprocess)
        .filter((task): task is IWireTask => task !== null);
}

export function parseWireTaskProviderRegistration(raw: unknown): IWireTaskProviderRegistration | null {
    const p = raw as TaskEnvelope;
    if (!isFiniteNumber(p?.handle) || typeof p.type !== "string" || typeof p.extensionId !== "string") return null;
    return { handle: p.handle, type: p.type, extensionId: p.extensionId };
}

export function parseWireTaskProviderHandle(raw: unknown): IWireTaskProviderHandle | null {
    const p = raw as TaskEnvelope;
    return isFiniteNumber(p?.handle) ? { handle: p.handle } : null;
}

export function parseWireTaskFilter(raw: unknown): IWireTaskFilter {
    const type = (raw as TaskEnvelope)?.type;
    return typeof type === "string" ? { type } : {};
}

export function parseWireTaskExecuteRequest(raw: unknown): WireTaskExecuteRequest | null {
    const p = raw as TaskEnvelope;
    if (typeof p?.id === "string") return { id: p.id };
    const task = parseWireTaskFromSubprocess(p?.task);
    return task === null ? null : { task };
}

export function parseWireTaskExecutionId(raw: unknown): IWireTaskExecutionId | null {
    const id = (raw as TaskEnvelope)?.id;
    return typeof id === "string" ? { id } : null;
}

export function parseWireUpdateWorkspaceFolders(raw: unknown): IWireUpdateWorkspaceFolders | null {
    const p = raw as Partial<Record<keyof IWireUpdateWorkspaceFolders, unknown>> | null | undefined;
    if (typeof p?.index !== "number" || typeof p.deleteCount !== "number") return null;
    // Even one foreign folder makes the whole request foreign: carrying out a part of it isn't allowed.
    if (!Array.isArray(p.foldersToAdd) || !p.foldersToAdd.every(isWireWorkspaceFolderToAdd)) return null;
    return {
        extensionId: typeof p.extensionId === "string" ? p.extensionId : null,
        index: p.index,
        deleteCount: p.deleteCount,
        foldersToAdd: p.foldersToAdd,
    };
}

function isWireWorkspaceFolderToAdd(raw: unknown): raw is IWireWorkspaceFolderToAdd {
    const p = raw as { uri?: unknown; name?: unknown } | null;
    return typeof p?.uri === "string" && typeof p.name === "string";
}

function parseWireDialogFilters(raw: unknown): IWireDialogFilter[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const filters: IWireDialogFilter[] = [];
    for (const entry of raw) {
        const filter = entry as { name?: unknown; extensions?: unknown } | null | undefined;
        if (typeof filter?.name !== "string" || !Array.isArray(filter.extensions)) continue;
        filters.push({
            name: filter.name,
            extensions: filter.extensions.filter((ext): ext is string => typeof ext === "string"),
        });
    }
    return filters;
}

export function parseWireOpenDialogRequest(raw: unknown): IWireOpenDialogRequest {
    const p = (raw ?? {}) as Record<string, unknown>;
    return {
        defaultUri: optionalWireString(p.defaultUri),
        openLabel: optionalWireString(p.openLabel),
        canSelectFiles: optionalWireBoolean(p.canSelectFiles),
        canSelectFolders: optionalWireBoolean(p.canSelectFolders),
        canSelectMany: optionalWireBoolean(p.canSelectMany),
        filters: parseWireDialogFilters(p.filters),
        title: optionalWireString(p.title),
    };
}

export function parseWireSaveDialogRequest(raw: unknown): IWireSaveDialogRequest {
    const p = (raw ?? {}) as Record<string, unknown>;
    return {
        defaultUri: optionalWireString(p.defaultUri),
        saveLabel: optionalWireString(p.saveLabel),
        filters: parseWireDialogFilters(p.filters),
        title: optionalWireString(p.title),
    };
}

export function parseWireFileIndexResult(raw: unknown): IFileIndexResult {
    if (typeof raw !== "object" || raw === null) throw new Error("search.fileIndex: result must be an object");
    return { limitHit: (raw as { limitHit?: unknown }).limitHit === true };
}

/** Throws on a foreign response; a malformed match is dropped, the rest of the list stands. */
export function parseWireFileQueryResult(raw: unknown): IFileQueryResult {
    const { matches, complete, limitHit } = (raw ?? {}) as {
        matches?: unknown;
        complete?: unknown;
        limitHit?: unknown;
    };
    if (!Array.isArray(matches)) throw new Error("search.fileQuery: the result must carry a matches array");
    return {
        matches: matches.flatMap((m: unknown): IRawFileMatch[] => {
            const { folder, relativePath, score, matchedIndices } = (m ?? {}) as {
                folder?: unknown;
                relativePath?: unknown;
                score?: unknown;
                matchedIndices?: unknown;
            };
            if (!isFiniteNumber(folder) || typeof relativePath !== "string") return [];
            if (!isFiniteNumber(score) || !Array.isArray(matchedIndices)) return [];
            return [{ folder, relativePath, score, matchedIndices: matchedIndices.filter(isFiniteNumber) }];
        }),
        complete: complete === true,
        limitHit: limitHit === true,
    };
}
