/**
 * Mirrors upstream `extHostTypeConverters.ts`. The host does not re-validate subprocess
 * responses: this module guarantees the shape; extension objects are checked by duck
 * typing: fields are writable, and the object itself may come from a foreign bundle.
 */
import type * as vscode from "vscode";

import { Uri } from "../../../base/common/uri.ts";
import { comparePositions, createPosition, type IPosition } from "../../../editor/common/core/iPosition.ts";
import { createRange, type IRange, rangesEqual } from "../../../editor/common/core/iRange.ts";
import type { IColor, IColorInformation } from "../../../editor/common/languages/iColorSource.ts";
import {
    CompletionItemInsertTextRule,
    CompletionItemTag,
    type ICompletionItemRanges,
    type ICoreCompletionItem,
} from "../../../editor/common/languages/iCompletionSource.ts";
import type { ICoreDefinitionLocation } from "../../../editor/common/languages/iDefinitionSource.ts";
import type { ICoreDocumentSymbol } from "../../../editor/common/languages/iDocumentSymbolSource.ts";
import type { InlineValue } from "../../../editor/common/languages/iInlineValuesSource.ts";
import type {
    ICoreParameterInfo,
    ICoreSignature,
    ICoreSignatureHelp,
} from "../../../editor/common/languages/iSignatureHelpSource.ts";
import type {
    ICoreWorkspaceSymbol,
    ICoreWorkspaceSymbolLocation,
} from "../../../editor/common/languages/iWorkspaceSymbolSource.ts";

import type { ExtHostTextDocument } from "./extHostDocuments.ts";
import type { IWireThemeIcon } from "./treeViewWireTypes.ts";
import {
    Diagnostic,
    EndOfLine,
    Hover,
    InlineValueEvaluatableExpression,
    InlineValueText,
    InlineValueVariableLookup,
    MarkdownString,
    ParameterInformation,
    Position,
    Range,
    Selection,
    SignatureHelp,
    SignatureInformation,
    SnippetString,
    SnippetTextEdit,
    type TextEdit,
    WorkspaceEdit,
} from "./vscodeTypes.ts";
import type {
    IWireCodeLensCommand,
    IWireDecorationOptions,
    IWireDocumentHighlight,
    IWireDocumentLink,
    IWireDocumentPasteEdit,
    IWireDocumentPasteEditContent,
    IWireEditorEdit,
    IWireEvaluatableExpression,
    IWireInlayHint,
    IWireInlayHintDetails,
    IWireInlayHintLabelPart,
    IWireInlineCompletionItem,
    IWireLinkedEditingRanges,
    IWireMarkdownString,
    IWireSelection,
    IWireWorkspaceEditOp,
    IWireWorkspaceTextEdit,
    SerializedColor,
    SerializedDecorationAttachmentRenderOptions,
    SerializedDecorationInstanceRenderOptions,
    SerializedDecorationRenderOptions,
    SerializedThemableDecorationInstanceRenderOptions,
    SerializedThemableDecorationRenderOptions,
    WireFoldingRange,
    WireInlayHintCacheId,
    WireMarker,
    WireRenamePrepare,
    WireTextEdit,
} from "./wireTypes.ts";
import { parseWireStringArray } from "./wireTypes.ts";

function isFiniteNumber(raw: unknown): raw is number {
    return Number.isFinite(raw);
}

/**
 * An inverted range is flipped: the `Range` constructor keeps `start <= end`,
 * a duck-typed object does not. `Position` clamps to zero but lets `NaN` through.
 */
export function rangeFrom(raw: unknown): IRange | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as { start?: { line?: unknown; character?: unknown }; end?: { line?: unknown; character?: unknown } };
    const { start, end } = r;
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
    const from = createPosition(start.line, start.character);
    const to = createPosition(end.line, end.character);
    // Stryker disable next-line EqualityOperator: on equal bounds both branches produce the same range
    return comparePositions(from, to) <= 0 ? { start: from, end: to } : { start: to, end: from };
}

export function toVscodeRange(range: IRange): Range {
    return new Range(range.start.line, range.start.character, range.end.line, range.end.character);
}

/**
 * A broken range is dropped, just as the host's decoration parsing would drop it; a bare `Range` goes without
 * `renderOptions` and `hoverMessage`.
 */
export function normalizeDecorationRanges(
    rangesOrOptions: readonly vscode.Range[] | readonly vscode.DecorationOptions[],
): IWireDecorationOptions[] {
    return rangesOrOptions.flatMap((item): IWireDecorationOptions[] => {
        if (!("range" in item)) {
            const range = rangeFrom(item);
            return range === null ? [] : [{ range }];
        }
        const range = rangeFrom(item.range);
        if (range === null) return [];
        const renderOptions = asObject(item.renderOptions);
        const hoverMessage = serializeHoverContents(item.hoverMessage);
        return [
            {
                range,
                ...(renderOptions === undefined
                    ? {}
                    : { renderOptions: serializeInstanceRenderOptions(renderOptions) }),
                ...(hoverMessage.length === 0 ? {} : { hoverMessage }),
            },
        ];
    });
}

export function toVscodeSelection(s: IWireSelection): vscode.Selection {
    return new Selection(new Position(s.anchorLine, s.anchorCharacter), new Position(s.activeLine, s.activeCharacter));
}

export function toWireSelection(selection: vscode.Selection): IWireSelection {
    return {
        anchorLine: selection.anchor.line,
        anchorCharacter: selection.anchor.character,
        activeLine: selection.active.line,
        activeCharacter: selection.active.character,
    };
}

export function toWireEditRange(location: vscode.Range | vscode.Position): IRange | null {
    const asRange = location as { start?: vscode.Position; end?: vscode.Position };
    if (asRange.start !== undefined && asRange.end !== undefined) {
        return rangeFrom(location);
    }
    const pos = location as vscode.Position;
    return createRange(pos.line, pos.character, pos.line, pos.character);
}

export function serializeColor(value: unknown): SerializedColor | undefined {
    if (typeof value === "string") return value;
    if (typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string") {
        return { $themeColor: (value as { id: string }).id };
    }
    return undefined;
}

function serializeThemableDecorationRenderOptions(
    o: Record<string, unknown>,
): SerializedThemableDecorationRenderOptions {
    const result: {
        backgroundColor?: SerializedColor;
        color?: SerializedColor;
        overviewRulerColor?: SerializedColor;
        fontStyle?: string;
        fontWeight?: string;
        textDecoration?: string;
        opacity?: string;
        gutterIconPath?: string;
    } & SerializedThemableDecorationInstanceRenderOptions = serializeThemableInstanceRenderOptions(o);
    const bg = serializeColor(o.backgroundColor);
    if (bg !== undefined) result.backgroundColor = bg;
    const color = serializeColor(o.color);
    if (color !== undefined) result.color = color;
    const overview = serializeColor(o.overviewRulerColor);
    if (overview !== undefined) result.overviewRulerColor = overview;
    if (typeof o.fontStyle === "string") result.fontStyle = o.fontStyle;
    if (typeof o.fontWeight === "string") result.fontWeight = o.fontWeight;
    if (typeof o.textDecoration === "string") result.textDecoration = o.textDecoration;
    if (typeof o.opacity === "string") result.opacity = o.opacity;
    const gutterIcon = gutterIconText(o.gutterIconPath);
    if (gutterIcon !== undefined) result.gutterIconPath = gutterIcon;
    return result;
}

/** Upstream `pathOrURIToURI`: a string is a file path. */
function gutterIconText(value: unknown): string | undefined {
    if (typeof value === "string") return Uri.file(value).toString();
    return typeof value === "object" && value !== null ? uriText(value) : undefined;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

/**
 * Only what a cell can draw: the text, its colors, its attributes, the horizontal margin and the width
 * (`borderColor` colors a swatch). Borders, padding, height and fonts have no cell counterpart.
 */
function serializeAttachment(o: Record<string, unknown>): SerializedDecorationAttachmentRenderOptions {
    const result: {
        contentText?: string;
        color?: SerializedColor;
        backgroundColor?: SerializedColor;
        borderColor?: SerializedColor;
        fontStyle?: string;
        fontWeight?: string;
        textDecoration?: string;
        margin?: string;
        width?: string;
    } = {};
    if (typeof o.contentText === "string") result.contentText = o.contentText;
    const color = serializeColor(o.color);
    if (color !== undefined) result.color = color;
    const bg = serializeColor(o.backgroundColor);
    if (bg !== undefined) result.backgroundColor = bg;
    const border = serializeColor(o.borderColor);
    if (border !== undefined) result.borderColor = border;
    if (typeof o.fontStyle === "string") result.fontStyle = o.fontStyle;
    if (typeof o.fontWeight === "string") result.fontWeight = o.fontWeight;
    if (typeof o.textDecoration === "string") result.textDecoration = o.textDecoration;
    if (typeof o.margin === "string") result.margin = o.margin;
    if (typeof o.width === "string") result.width = o.width;
    return result;
}

function serializeThemableInstanceRenderOptions(
    o: Record<string, unknown>,
): SerializedThemableDecorationInstanceRenderOptions {
    const result: {
        before?: SerializedDecorationAttachmentRenderOptions;
        after?: SerializedDecorationAttachmentRenderOptions;
    } = {};
    const before = asObject(o.before);
    if (before !== undefined) result.before = serializeAttachment(before);
    const after = asObject(o.after);
    if (after !== undefined) result.after = serializeAttachment(after);
    return result;
}

function serializeInstanceRenderOptions(o: Record<string, unknown>): SerializedDecorationInstanceRenderOptions {
    const result: {
        light?: SerializedThemableDecorationInstanceRenderOptions;
        dark?: SerializedThemableDecorationInstanceRenderOptions;
    } & SerializedThemableDecorationInstanceRenderOptions = serializeThemableInstanceRenderOptions(o);
    const light = asObject(o.light);
    if (light !== undefined) result.light = serializeThemableInstanceRenderOptions(light);
    const dark = asObject(o.dark);
    if (dark !== undefined) result.dark = serializeThemableInstanceRenderOptions(dark);
    return result;
}

export function serializeDecorationRenderOptions(options: unknown): SerializedDecorationRenderOptions {
    const o = asObject(options) ?? {};
    const result: {
        isWholeLine?: boolean;
        rangeBehavior?: number;
        overviewRulerLane?: number;
        light?: SerializedThemableDecorationRenderOptions;
        dark?: SerializedThemableDecorationRenderOptions;
    } & SerializedThemableDecorationRenderOptions = serializeThemableDecorationRenderOptions(o);
    if (typeof o.isWholeLine === "boolean") result.isWholeLine = o.isWholeLine;
    if (typeof o.rangeBehavior === "number") result.rangeBehavior = o.rangeBehavior;
    if (typeof o.overviewRulerLane === "number") result.overviewRulerLane = o.overviewRulerLane;
    const light = asObject(o.light);
    if (light !== undefined) result.light = serializeThemableDecorationRenderOptions(light);
    const dark = asObject(o.dark);
    if (dark !== undefined) result.dark = serializeThemableDecorationRenderOptions(dark);
    return result;
}

/** A blind `String()` would put "[object Object]" into the marker here. */
function messageText(message: unknown): string {
    // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent — without this branch the string goes to the final `toString()`, which returns the string itself; the branch is for the types and the reader
    if (typeof message === "string") return message;
    if (message === undefined || message === null) return "";
    if (typeof message === "object") {
        const value = (message as { value?: unknown }).value;
        return typeof value === "string" ? value : "";
    }
    return (message as { toString(): string }).toString();
}

/** No branch for strings is needed: their `toString()` is the string itself. */
function uriText(uri: unknown): string {
    return (uri as { toString(): string }).toString();
}

/**
 * No `range` means the start of the file; a broken range → `null`: the marker is dropped, as
 * in the host's parsing, instead of crashing the extension's `collection.set`.
 */
export function toWireMarker(diag: unknown): WireMarker | null {
    const d = diag as {
        range?: unknown;
        message?: unknown;
        severity?: unknown;
        code?: unknown;
        source?: unknown;
    };
    const range = d.range == null ? createRange(0, 0, 0, 0) : rangeFrom(d.range);
    if (range === null) return null;
    // The rich `{ value, target }` form (eslint sends it): the TUI has nowhere to open target.
    const rawCode = typeof d.code === "object" && d.code !== null ? (d.code as { value?: unknown }).value : d.code;
    const code = typeof rawCode === "string" || typeof rawCode === "number" ? String(rawCode) : undefined;
    return {
        severity: typeof d.severity === "number" ? d.severity : 0,
        range,
        message: messageText(d.message),
        ...(code !== undefined ? { code } : {}),
        ...(typeof d.source === "string" ? { source: d.source } : {}),
    };
}

/** Like upstream `Diagnostic.to`. */
export function toVscodeDiagnostic(marker: WireMarker): vscode.Diagnostic {
    const diag = new Diagnostic(toVscodeRange(marker.range), marker.message, marker.severity);
    diag.code = marker.code;
    diag.source = marker.source;
    return diag;
}

export function serializeDefinitionLocation(item: unknown): ICoreDefinitionLocation | null {
    if (typeof item !== "object" || item === null) return null;
    const link = item as { targetUri?: unknown; targetRange?: unknown; targetSelectionRange?: unknown };
    if (link.targetUri != null) {
        return serializeLocation(link.targetUri, link.targetSelectionRange ?? link.targetRange);
    }
    const loc = item as { uri?: unknown; range?: unknown };
    if (loc.uri == null) return null;
    return serializeLocation(loc.uri, loc.range);
}

function serializeLocation(rawUri: unknown, rawRange: unknown): ICoreDefinitionLocation | null {
    const uri = uriText(rawUri);
    const range = rangeFrom(rawRange);
    return range === null || uri === "" ? null : { uri, range };
}

/**
 * A missing placeholder is filled from the range text (as upstream promises):
 * only the subprocess has the document.
 */
export function serializeRenamePrepare(raw: unknown, doc: ExtHostTextDocument): WireRenamePrepare | null {
    // The shape is not checked: the caller rejects `null`/`undefined`, range parsing rejects primitives.
    const holder = raw as { range?: unknown; placeholder?: unknown };
    const rangeSource = holder.range === undefined ? raw : holder.range;
    const range = rangeFrom(rangeSource);
    if (range === null) return null;
    if (typeof holder.placeholder === "string" && holder.placeholder !== "") {
        return { placeholder: holder.placeholder };
    }
    const text = doc.getText(toVscodeRange(range));
    // Empty range: the core fills in the word under the cursor.
    return text === "" ? null : { placeholder: text };
}

/** Markup is left as is: the UI consumer strips it. */
export function serializeHoverContents(raw: unknown): string[] {
    const blocks: string[] = [];
    for (const block of Array.isArray(raw) ? raw : [raw]) {
        const value = readHoverBlock(block);
        if (value !== null && value.trim() !== "") blocks.push(value);
    }
    return blocks;
}

/**
 * With `supportThemeIcons` upstream draws `$(name)` as an icon and an escaped `\\$(name)` (what `appendText`
 * writes) as the literal `$(name)`. The hover draws no icons, so the escape's own backslash goes here, before
 * the markdown loses the flag; parentheses may be markdown-escaped too (`\\$\(name\)`).
 */
const ESCAPED_THEME_ICON = /\\\\(\$\\?\([A-Za-z0-9-]+(?:~[A-Za-z]+)?\\?\))/g;

function readHoverBlock(block: unknown): string | null {
    if (typeof block === "string") return block;
    if (typeof block !== "object" || block === null) return null;
    const b = block as { value?: unknown; language?: unknown; supportThemeIcons?: unknown };
    if (typeof b.value !== "string") return null;
    if (b.supportThemeIcons === true) return b.value.replace(ESCAPED_THEME_ICON, "$1");
    // Legacy `MarkedString` goes into a fence so the UI can tell code from prose.
    if (typeof b.language !== "string" || b.language === "") return b.value;
    return `\`\`\`${b.language}\n${b.value}\n\`\`\``;
}

/**
 * Upstream's `HoverAdapter.provideHover` and the `Hover.from`/`Hover.to` round trip: no contents is no hover,
 * a missing range is the word at the position or an empty range there, contents become MarkdownStrings.
 */
export function toApiHover(raw: unknown, document: vscode.TextDocument, position: vscode.Position): Hover | null {
    const { contents, range } = (raw ?? {}) as { contents?: unknown; range?: unknown };
    if (!Array.isArray(contents) || contents.length === 0) return null;
    const given = rangeFrom(range);
    return new Hover(
        contents.map(toApiMarkdown),
        given === null
            ? (document.getWordRangeAtPosition(position) ?? new Range(position, position))
            : toVscodeRange(given),
    );
}

/**
 * Upstream's `MarkdownString.from` then `.to`. Not `readHoverBlock`: that one makes text for our own hover widget
 * (icon escapes undone, blank blocks dropped), while an extension gets back what upstream gives it.
 */
function toApiMarkdown(block: unknown): MarkdownString {
    if (typeof block === "string") return new MarkdownString(block);
    const { language, value } = (block ?? {}) as { language?: unknown; value?: unknown };
    if (typeof language === "string" && typeof value === "string") {
        return new MarkdownString(`\`\`\`${language}\n${value}\n\`\`\`\n`);
    }
    if (!(block instanceof MarkdownString)) return new MarkdownString();
    const copy = new MarkdownString(block.value, block.supportThemeIcons);
    copy.isTrusted = block.isTrusted;
    copy.supportHtml = block.supportHtml;
    copy.baseUri = block.baseUri;
    return copy;
}

/**
 * Parsing is strict: a broken signature or parameter rejects the whole response, since
 * dropping one element would silently shift the `activeSignature`/`activeParameter` indices.
 */
export function serializeSignatureHelp(raw: unknown): ICoreSignatureHelp | null {
    if (typeof raw !== "object" || raw === null) return null;
    const help = raw as { signatures?: unknown; activeSignature?: unknown; activeParameter?: unknown };
    if (!Array.isArray(help.signatures) || help.signatures.length === 0) return null;

    const signatures: ICoreSignature[] = [];
    for (const item of help.signatures) {
        const signature = serializeSignature(item);
        if (signature === null) return null;
        signatures.push(signature);
    }

    return {
        signatures,
        activeSignature: clampSignatureIndex(help.activeSignature, signatures.length),
        // `-1` is a legal "no active parameter"; there is no lower bound.
        activeParameter: isFiniteNumber(help.activeParameter) ? help.activeParameter : 0,
    };
}

function clampSignatureIndex(raw: unknown, length: number): number {
    if (!Number.isInteger(raw)) return 0;
    const index = raw as number;
    // Stryker disable next-line EqualityOperator: at index === 0 both bounds give zero — the same index as without the clamp
    if (index < 0 || index >= length) return 0;
    return index;
}

function serializeSignature(raw: unknown): ICoreSignature | null {
    if (!isDuckObject(raw)) return null;
    const item = raw as { label?: unknown; documentation?: unknown; parameters?: unknown; activeParameter?: unknown };
    if (typeof item.label !== "string") return null;

    const parameters: ICoreParameterInfo[] = [];
    if (item.parameters !== undefined) {
        if (!Array.isArray(item.parameters)) return null;
        for (const parameter of item.parameters) {
            const serialized = serializeParameter(parameter);
            if (serialized === null) return null;
            parameters.push(serialized);
        }
    }

    const documentation = readDocumentationText(item.documentation);
    return {
        label: item.label,
        parameters,
        ...(documentation === undefined || documentation === "" ? {} : { documentation }),
        ...(isFiniteNumber(item.activeParameter) ? { activeParameter: item.activeParameter } : {}),
    };
}

function serializeParameter(raw: unknown): ICoreParameterInfo | null {
    if (!isDuckObject(raw)) return null;
    const item = raw as { label?: unknown; documentation?: unknown };
    const label = serializeParameterLabel(item.label);
    if (label === null) return null;
    const documentation = readDocumentationText(item.documentation);
    return { label, ...(documentation === undefined || documentation === "" ? {} : { documentation }) };
}

/** A separate function so the runtime-redundant `typeof` conjunct is suppressed in one place. */
function isDuckObject(raw: unknown): boolean {
    if (raw === null) return false;
    // Stryker disable next-line ConditionalExpression: see above — the callers' field checks filter out primitives
    return typeof raw === "object";
}

/** Offsets are a half-open interval `[start, end)`. */
function serializeParameterLabel(raw: unknown): string | readonly [number, number] | null {
    if (typeof raw === "string") return raw;
    if (!Array.isArray(raw) || raw.length !== 2) return null;
    const [start, end] = raw as unknown[];
    if (!isFiniteNumber(start) || !isFiniteNumber(end)) return null;
    return [start, end];
}

/** The shape is not checked: this is an echo of the core's own hint. */
export function toVscodeSignatureHelp(help: ICoreSignatureHelp): SignatureHelp {
    const result = new SignatureHelp();
    result.signatures = help.signatures.map(toVscodeSignature);
    result.activeSignature = help.activeSignature;
    result.activeParameter = help.activeParameter;
    return result;
}

function toVscodeSignature(signature: ICoreSignature): SignatureInformation {
    const info = new SignatureInformation(signature.label, signature.documentation);
    info.parameters = signature.parameters.map(
        (parameter) =>
            new ParameterInformation(
                typeof parameter.label === "string" ? parameter.label : [parameter.label[0], parameter.label[1]],
                parameter.documentation,
            ),
    );
    info.activeParameter = signature.activeParameter;
    return info;
}

function readLabel(item: vscode.CompletionItem): string | undefined {
    const label = (item as { label?: unknown }).label;
    if (typeof label === "string") return label;
    if (typeof label === "object" && label !== null && typeof (label as { label?: unknown }).label === "string") {
        return (label as { label: string }).label;
    }
    return undefined;
}

function readLabelDetails(item: vscode.CompletionItem): { detail?: string; description?: string } {
    const label = (item as { label?: unknown }).label;
    if (typeof label !== "object" || label === null) return {};
    const parts = label as { detail?: unknown; description?: unknown };
    return {
        ...(typeof parts.detail === "string" ? { detail: parts.detail } : {}),
        ...(typeof parts.description === "string" ? { description: parts.description } : {}),
    };
}

/** A `SnippetString` goes as its template, as upstream `CompletionItem.from`, and accept inserts it as a snippet. */
function readInsertText(item: vscode.CompletionItem, label: string): { text: string; isSnippet: boolean } {
    const insert = (item as { insertText?: unknown }).insertText;
    if (typeof insert === "string") return { text: insert, isSnippet: false };
    if (insert instanceof SnippetString) return { text: insert.value, isSnippet: true };
    if (typeof insert === "object" && insert !== null && typeof (insert as { value?: unknown }).value === "string") {
        return { text: (insert as { value: string }).value, isSnippet: false };
    }
    return { text: label, isSnippet: false };
}

export function readDocumentation(item: vscode.CompletionItem): string | undefined {
    return readDocumentationText((item as { documentation?: unknown }).documentation);
}

function readDocumentationText(doc: unknown): string | undefined {
    if (typeof doc === "string") return doc;
    if (typeof doc === "object" && doc !== null && typeof (doc as { value?: unknown }).value === "string") {
        return (doc as { value: string }).value;
    }
    return undefined;
}

/** By shape, not `instanceof`: a `Range` from a foreign bundle is a range too. */
function readRange(item: vscode.CompletionItem): IRange | ICompletionItemRanges | undefined {
    const raw = (item as { range?: unknown }).range;
    if (raw === undefined || raw === null) return undefined;
    const { inserting, replacing } = raw as { inserting?: unknown; replacing?: unknown };
    if (replacing === undefined) return rangeFrom(raw) ?? undefined;
    const replace = rangeFrom(replacing);
    if (replace === null) return undefined;
    const insert = rangeFrom(inserting);
    return insert === null ? replace : { insert, replace };
}

/** `id` is the item key in the response cache; the host resolves the item by it later. */
export function serializeCompletionItem(item: vscode.CompletionItem, id: string): ICoreCompletionItem | null {
    const label = readLabel(item);
    if (label === undefined || label === "") return null;
    const labelDetails = readLabelDetails(item);
    const command = (item as { command?: { command?: unknown; arguments?: unknown } | null }).command;
    const kind = (item as { kind?: unknown }).kind;
    const detail = (item as { detail?: unknown }).detail;
    const sortText = (item as { sortText?: unknown }).sortText;
    const filterText = (item as { filterText?: unknown }).filterText;
    const documentation = readDocumentation(item);
    // The old `textEdit` wins over `insertText` and `range`, as upstream `_convertCompletionItem`.
    const textEdit = serializeTextEdit((item as { textEdit?: unknown }).textEdit);
    const range = textEdit?.range ?? readRange(item);
    const additionalEdits = readAdditionalTextEdits(item);
    const tags = readCompletionTags(item);
    const commitCharacters = readCommitCharacters(item);
    // The old `textEdit` is text, as upstream.
    const insert = textEdit === null ? readInsertText(item, label) : { text: textEdit.text, isSnippet: false };
    const insertTextRules =
        ((item as { keepWhitespace?: unknown }).keepWhitespace === true
            ? CompletionItemInsertTextRule.KeepWhitespace
            : 0) | (insert.isSnippet ? CompletionItemInsertTextRule.InsertAsSnippet : 0);
    return {
        label,
        insertText: insert.text,
        id,
        ...(labelDetails.detail !== undefined ? { labelDetail: labelDetails.detail } : {}),
        ...(labelDetails.description !== undefined ? { labelDescription: labelDetails.description } : {}),
        ...(isFiniteNumber(kind) ? { kind } : {}),
        ...(typeof detail === "string" ? { detail } : {}),
        ...(documentation !== undefined ? { documentation } : {}),
        ...(typeof command?.command === "string" && command.command !== ""
            ? {
                  command: {
                      command: command.command,
                      ...(Array.isArray(command.arguments) ? { arguments: command.arguments } : {}),
                  },
              }
            : {}),
        ...(range !== undefined ? { range } : {}),
        ...(typeof sortText === "string" ? { sortText } : {}),
        ...(typeof filterText === "string" ? { filterText } : {}),
        ...(additionalEdits.length > 0 ? { additionalEdits } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...((item as { preselect?: unknown }).preselect === true ? { preselect: true } : {}),
        ...(commitCharacters.length > 0 ? { commitCharacters } : {}),
        ...(insertTextRules !== 0 ? { insertTextRules } : {}),
    };
}

/** Unknown tags are dropped, as upstream `CompletionItemTag.from` maps them to nothing. */
function readCompletionTags(item: vscode.CompletionItem): CompletionItemTag[] {
    const raw = (item as { tags?: unknown }).tags;
    if (!Array.isArray(raw)) return [];
    return raw.some((tag) => tag === CompletionItemTag.Deprecated) ? [CompletionItemTag.Deprecated] : [];
}

function readCommitCharacters(item: vscode.CompletionItem): string[] {
    const chars = parseWireStringArray((item as { commitCharacters?: unknown }).commitCharacters) ?? [];
    return chars.filter((c) => c !== "");
}

export function readAdditionalTextEdits(item: vscode.CompletionItem): IWireEditorEdit[] {
    const raw = (item as { additionalTextEdits?: unknown }).additionalTextEdits;
    const edits: IWireEditorEdit[] = [];
    if (!Array.isArray(raw)) return edits;
    for (const edit of raw) {
        const wire = serializeTextEdit(edit);
        if (wire !== null) edits.push(wire);
    }
    return edits;
}

/** Without the command: it stays in the subprocess, the caller adds its address. */
export function serializeInlineCompletionItem(item: unknown): IWireInlineCompletionItem | null {
    // The typeof clause is defensive: a non-object without .insertText is filtered out by the next
    // guard (a primitive with a string insertText is impossible), so its mutants
    // are equivalent. null is rejected for real (the field access would throw).
    // Stryker disable next-line ConditionalExpression: see above
    if (typeof item !== "object" || item === null) return null;
    const obj = item as { insertText?: unknown; filterText?: unknown; range?: unknown };
    let text: Pick<IWireInlineCompletionItem, "insertText" | "isSnippet">;
    if (typeof obj.insertText === "string") {
        text = { insertText: obj.insertText };
    } else if (obj.insertText instanceof SnippetString) {
        text = { insertText: obj.insertText.value, isSnippet: true };
    } else {
        return null;
    }
    if (text.insertText === "") return null;
    const range = rangeFrom(obj.range);
    return {
        ...text,
        ...(typeof obj.filterText === "string" ? { filterText: obj.filterText } : {}),
        ...(range === null ? {} : { range }),
    };
}

export function serializeTextEdit(edit: unknown): IWireEditorEdit | null {
    if (typeof edit !== "object" || edit === null) return null;
    const e = edit as { range?: unknown; newText?: unknown };
    const range = rangeFrom(e.range);
    if (range === null || typeof e.newText !== "string") return null;
    return { range, text: e.newText };
}

function serializeSymbolTags(raw: unknown): number[] {
    return Array.isArray(raw) ? raw.filter(isFiniteNumber) : [];
}

function serializeDocumentSymbol(raw: vscode.DocumentSymbol): ICoreDocumentSymbol | null {
    const range = rangeFrom(raw.range);
    const selectionRange = rangeFrom(raw.selectionRange);
    if (range === null || selectionRange === null || typeof raw.name !== "string") return null;
    return {
        name: raw.name,
        detail: typeof raw.detail === "string" ? raw.detail : "",
        kind: raw.kind,
        tags: serializeSymbolTags(raw.tags),
        range,
        selectionRange,
        children: Array.isArray(raw.children) ? serializeDocumentSymbolList(raw.children) : [],
    };
}

function serializeDocumentSymbolList(raw: readonly vscode.DocumentSymbol[]): ICoreDocumentSymbol[] {
    return raw.flatMap((symbol) => serializeDocumentSymbol(symbol) ?? []);
}

/** Upstream `DocumentSymbolAdapter._asDocumentSymbolTree`: sorted by start, longest first, nested by containment. */
function symbolInformationToTree(infos: readonly vscode.SymbolInformation[]): ICoreDocumentSymbol[] {
    const elements = infos.flatMap((info): (ICoreDocumentSymbol & { children: ICoreDocumentSymbol[] })[] => {
        const range = rangeFrom(info.location.range);
        if (range === null) return [];
        return [
            {
                name: info.name || "!!MISSING: name!!",
                detail: "",
                kind: info.kind,
                tags: serializeSymbolTags(info.tags),
                containerName: info.containerName,
                range,
                selectionRange: range,
                children: [],
            },
        ];
    });
    elements.sort(
        (a, b) => comparePositions(a.range.start, b.range.start) || comparePositions(b.range.end, a.range.end),
    );
    const roots: ICoreDocumentSymbol[] = [];
    const parents: (typeof elements)[number][] = [];
    for (const element of elements) {
        while (parents.length > 0 && !strictlyContains(parents[parents.length - 1].range, element.range)) {
            parents.pop();
        }
        (parents.at(-1)?.children ?? roots).push(element);
        parents.push(element);
    }
    return roots;
}

/** The elements are sorted by start, so `inner` never starts before `outer`. */
function strictlyContains(outer: IRange, inner: IRange): boolean {
    return comparePositions(inner.end, outer.end) <= 0 && !rangesEqual(outer, inner);
}

/** A `SymbolInformation[]` answer becomes a tree in the subprocess, as upstream; anything malformed answers nothing. */
export function serializeDocumentSymbols(raw: unknown): ICoreDocumentSymbol[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const list = raw as readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[];
    return "location" in list[0]
        ? symbolInformationToTree(list as readonly vscode.SymbolInformation[])
        : serializeDocumentSymbolList(list as readonly vscode.DocumentSymbol[]);
}

/** A partial location has no range: the provider fills it in on resolve. */
export function serializeWorkspaceSymbolLocation(raw: unknown): ICoreWorkspaceSymbolLocation | null {
    const location = raw as { uri?: unknown; range?: unknown } | null | undefined;
    if (location?.uri == null) return null;
    const range = rangeFrom(location.range);
    return { uri: uriText(location.uri), ...(range === null ? {} : { range }) };
}

/** `null` for what upstream calls an INVALID SymbolInformation: no name; here also no location to open. */
export function serializeWorkspaceSymbol(
    raw: vscode.SymbolInformation | null | undefined,
): ICoreWorkspaceSymbol | null {
    if (!raw?.name) return null;
    const location = serializeWorkspaceSymbolLocation(raw.location);
    if (location === null) return null;
    return {
        name: raw.name,
        kind: raw.kind,
        tags: serializeSymbolTags(raw.tags),
        ...(raw.containerName ? { containerName: raw.containerName } : {}),
        location,
    };
}

export function serializeFoldingRange(range: vscode.FoldingRange): WireFoldingRange | null {
    const start = (range as { start?: unknown }).start;
    const end = (range as { end?: unknown }).end;
    // The typeof clause is for type narrowing: a non-number fails
    // `Number.isFinite` anyway, so replacing it with `false` is equivalent.
    // Stryker disable next-line ConditionalExpression: see above
    if (typeof start !== "number" || !Number.isFinite(start)) return null;
    // Stryker disable next-line ConditionalExpression: see above
    if (typeof end !== "number" || !Number.isFinite(end)) return null;
    const kind = (range as { kind?: unknown }).kind;
    return {
        start,
        end,
        ...(isFiniteNumber(kind) ? { kind } : {}),
    };
}

/**
 * Like upstream `SelectionRangeAdapter`: a response that does not cover every position, or a step
 * that does not contain the previous one, rejects the whole response. A cyclic `parent` is cut at the repeat.
 */
export function serializeSelectionRanges(raw: unknown, positions: readonly IPosition[]): IRange[][] {
    if (!Array.isArray(raw) || raw.length !== positions.length) return [];
    const result: IRange[][] = [];
    for (let i = 0; i < positions.length; i++) {
        const chain: IRange[] = [];
        let last: IRange = { start: positions[i], end: positions[i] };
        const seen = new Set<unknown>();
        let node: unknown = raw[i];
        while (typeof node === "object" && node !== null && !seen.has(node)) {
            seen.add(node);
            const range = rangeFrom((node as { range?: unknown }).range);
            if (range === null || !containsRange(range, last)) return [];
            chain.push(range);
            last = range;
            node = (node as { parent?: unknown }).parent;
        }
        result.push(chain);
    }
    return result;
}

function containsRange(outer: IRange, inner: IRange): boolean {
    return comparePositions(outer.start, inner.start) <= 0 && comparePositions(inner.end, outer.end) <= 0;
}

/**
 * Upstream `DocumentHighlight.from` over the provider's array. Not an array (`undefined`, `null`, garbage) is
 * `null`, the provider declined; an entry without a range is dropped.
 */
export function serializeDocumentHighlights(raw: unknown): IWireDocumentHighlight[] | null {
    if (!Array.isArray(raw)) return null;
    const result: IWireDocumentHighlight[] = [];
    for (const item of raw as unknown[]) {
        const range = rangeFrom((item as { range?: unknown } | null | undefined)?.range);
        if (range === null) continue;
        const kind = (item as { kind?: unknown }).kind;
        result.push({ range, ...(isFiniteNumber(kind) ? { kind } : {}) });
    }
    return result;
}

/**
 * Upstream `LinkedEditingRangeAdapter`: no `ranges` array (`undefined`, `null`, garbage) is `null`, the provider
 * declined; an entry that is not a range is dropped.
 */
/** Upstream `EvaluatableExpression.from`; a value without a range is no answer. */
export function serializeEvaluatableExpression(raw: unknown): IWireEvaluatableExpression | null {
    const value = raw as { range?: unknown; expression?: unknown } | null | undefined;
    const range = rangeFrom(value?.range);
    if (range === null) return null;
    const { expression } = value as { expression?: unknown };
    return typeof expression === "string" ? { range, expression } : { range };
}

export function serializeLinkedEditingRanges(raw: unknown): IWireLinkedEditingRanges | null {
    const value = raw as { ranges?: unknown; wordPattern?: unknown } | null | undefined;
    if (!Array.isArray(value?.ranges)) return null;
    const ranges: IRange[] = [];
    for (const item of value.ranges as unknown[]) {
        const range = rangeFrom(item);
        if (range !== null) ranges.push(range);
    }
    const { wordPattern } = value;
    return {
        ranges,
        ...(wordPattern instanceof RegExp
            ? { wordPattern: wordPattern.source, wordPatternFlags: wordPattern.flags }
            : {}),
    };
}

/**
 * Upstream `InlineValuesAdapter` and `InlineValue.from`: no array is `null`; an entry that is none of the three
 * classes, or has no range, is dropped (upstream fails the whole answer on it). An empty name or expression is
 * absent: upstream's core takes the range's text for it too.
 */
export function serializeInlineValues(raw: unknown): InlineValue[] | null {
    if (!Array.isArray(raw)) return null;
    const result: InlineValue[] = [];
    for (const item of raw as unknown[]) {
        const value = inlineValueFrom(item);
        if (value !== null) result.push(value);
    }
    return result;
}

function inlineValueFrom(item: unknown): InlineValue | null {
    const range = rangeFrom((item as { range?: unknown } | null | undefined)?.range);
    if (range === null) return null;
    if (item instanceof InlineValueText) return { type: "text", range, text: String(item.text as unknown) };
    if (item instanceof InlineValueVariableLookup) {
        return {
            type: "variable",
            range,
            ...(typeof item.variableName === "string" && item.variableName !== ""
                ? { variableName: item.variableName }
                : {}),
            caseSensitiveLookup: item.caseSensitiveLookup,
        };
    }
    if (item instanceof InlineValueEvaluatableExpression) {
        return {
            type: "expression",
            range,
            ...(typeof item.expression === "string" && item.expression !== "" ? { expression: item.expression } : {}),
        };
    }
    return null;
}

/** A channel outside [0, 1] is clamped; not a number (NaN included) — `null`, the color is dropped. */
function colorChannel(raw: unknown): number | null {
    if (typeof raw !== "number" || Number.isNaN(raw)) return null;
    return Math.min(1, Math.max(0, raw));
}

function colorFrom(raw: unknown): IColor | null {
    const c = (raw ?? {}) as Partial<Record<keyof IColor, unknown>>;
    const red = colorChannel(c.red);
    const green = colorChannel(c.green);
    const blue = colorChannel(c.blue);
    const alpha = colorChannel(c.alpha);
    if (red === null || green === null || blue === null || alpha === null) return null;
    return { red, green, blue, alpha };
}

/**
 * Upstream `ColorProviderAdapter.provideColors`. Deviation from upstream: an empty answer (or not an
 * array) is `null`, "no colors": in `auto` mode the default detector keeps working, as the spec of
 * #884 asks; upstream silences it by the mere registration of a provider for the document. A broken
 * entry is dropped, not the whole answer.
 */
export function serializeDocumentColors(raw: unknown): IColorInformation[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const colors: IColorInformation[] = [];
    for (const item of raw as unknown[]) {
        const info = (item ?? {}) as { range?: unknown; color?: unknown };
        const range = rangeFrom(info.range);
        const color = colorFrom(info.color);
        if (range !== null && color !== null) colors.push({ range, color });
    }
    return colors;
}

/**
 * Upstream `DocumentLink.from`, except that a broken entry is dropped, not the whole answer. The result lines up
 * with `valid`, the provider's own objects, for `resolveDocumentLink`.
 */
export function serializeDocumentLinks(raw: unknown): {
    readonly links: IWireDocumentLink[];
    readonly valid: readonly unknown[];
} {
    const links: IWireDocumentLink[] = [];
    const valid: unknown[] = [];
    // Stryker disable next-line ArrayDeclaration: an element that is no link is dropped just as there being none
    for (const item of Array.isArray(raw) ? (raw as unknown[]) : []) {
        const link = (item ?? {}) as { range?: unknown; target?: unknown; tooltip?: unknown };
        const range = rangeFrom(link.range);
        if (range === null) continue;
        if (link.target !== undefined && link.target !== null && !Uri.isUri(link.target)) continue;
        links.push({
            id: valid.length,
            range,
            target: documentLinkTarget(item) ?? undefined,
            tooltip: typeof link.tooltip === "string" ? link.tooltip : undefined,
        });
        valid.push(item);
    }
    return { links, valid };
}

/**
 * `null` — no target yet, or a `resolveDocumentLink` that did not give one. As upstream's opener turns a URI into an
 * href: `toString()` alone would encode the `=`, `&` and `@` a url needs as they are.
 */
export function documentLinkTarget(raw: unknown): string | null {
    const target = (raw as { target?: unknown }).target;
    return Uri.isUri(target) ? encodeURI(target.toString(true)) : null;
}

/** Upstream `MarkdownString.fromStrict`, reduced to what the tooltips read; anything else is no tooltip. */
export function tooltipField(raw: unknown): { tooltip?: string | IWireMarkdownString } {
    if (typeof raw === "string") return { tooltip: raw };
    const markdown = raw as Partial<vscode.MarkdownString> | null | undefined;
    if (typeof markdown?.value !== "string") return {};
    return {
        tooltip: {
            value: markdown.value,
            ...(markdown.isTrusted === undefined ? {} : { isTrusted: markdown.isTrusted }),
            ...(markdown.supportThemeIcons === undefined ? {} : { supportThemeIcons: markdown.supportThemeIcons }),
        },
    };
}

/** The parts that cross the wire, the extension's own objects: upstream skips an empty part. */
export function inlayHintLabelParts(label: unknown): vscode.InlayHintLabelPart[] {
    if (!Array.isArray(label)) return [];
    return (label as (Partial<vscode.InlayHintLabelPart> | null | undefined)[]).filter(
        (part): part is vscode.InlayHintLabelPart => typeof part?.value === "string" && part.value !== "",
    );
}

function serializeInlayHintLabelPart(part: vscode.InlayHintLabelPart): IWireInlayHintLabelPart {
    // Upstream `Location.isLocation`: anything else is no location.
    const location = Uri.isUri(part.location?.uri) ? serializeDefinitionLocation(part.location) : null;
    const command = serializeCodeLensCommand(part.command);
    return {
        value: part.value,
        ...tooltipField(part.tooltip),
        ...(location === null ? {} : { location }),
        ...(command === null ? {} : { command }),
    };
}

/** One broken edit drops them all: accepting a hint by a half of its edits would break the code. */
function textEditsField(raw: unknown): { textEdits?: IWireEditorEdit[] } {
    if (!Array.isArray(raw)) return {};
    const textEdits = raw.map(serializeTextEdit).filter((edit) => edit !== null);
    return textEdits.length === raw.length ? { textEdits } : {};
}

/** `null` — an empty label, which upstream calls invalid (`_isValidInlayHint`). */
export function serializeInlayHintDetails(raw: unknown): IWireInlayHintDetails | null {
    const hint = (raw ?? {}) as { label?: unknown; tooltip?: unknown; textEdits?: unknown };
    const label =
        typeof hint.label === "string" ? hint.label : inlayHintLabelParts(hint.label).map(serializeInlayHintLabelPart);
    if (label.length === 0) return null;
    return { label, ...tooltipField(hint.tooltip), ...textEditsField(hint.textEdits) };
}

function inlayHintFrom(raw: unknown, range: IRange, cacheId: WireInlayHintCacheId): IWireInlayHint | null {
    const hint = (raw ?? {}) as {
        position?: { line?: unknown; character?: unknown };
        kind?: unknown;
        paddingLeft?: unknown;
        paddingRight?: unknown;
    };
    const line = hint.position?.line;
    const character = hint.position?.character;
    if (!isFiniteNumber(line) || !isFiniteNumber(character)) return null;
    const position = createPosition(line, character);
    if (comparePositions(position, range.start) < 0 || comparePositions(position, range.end) > 0) return null;
    const details = serializeInlayHintDetails(raw);
    if (details === null) return null;
    return {
        cacheId,
        position,
        ...details,
        // The host validates the kind: it drops the one hint with an unknown value.
        ...(hint.kind === undefined || hint.kind === null ? {} : { kind: hint.kind as 1 | 2 }),
        ...(hint.paddingLeft === true ? { paddingLeft: true } : {}),
        ...(hint.paddingRight === true ? { paddingRight: true } : {}),
    };
}

/**
 * Upstream `InlayHintsAdapter.provideInlayHints`: an empty label or a position outside the requested range costs
 * that one hint (`_isValidInlayHint`), the indices of the others in the `session` stay.
 */
export function serializeInlayHints(raw: readonly unknown[], range: IRange, session: number): IWireInlayHint[] {
    return raw.map((item, index) => inlayHintFrom(item, range, [session, index])).filter((hint) => hint !== null);
}

/** `null` — no command to show: nothing, or no title. A command without an id is upstream's plain label. */
export function serializeCodeLensCommand(raw: unknown): IWireCodeLensCommand | null {
    const command = (raw ?? {}) as { command?: unknown; title?: unknown; tooltip?: unknown };
    if (typeof command.title !== "string") return null;
    return {
        id: typeof command.command === "string" ? command.command : "",
        title: command.title,
        ...(typeof command.tooltip === "string" ? { tooltip: command.tooltip } : {}),
    };
}

/**
 * Upstream `resolvePasteEdit`'s answer. `null` — no text to insert, or a broken additional edit: half of a paste is
 * worse than a plain one.
 */
export function serializeDocumentPasteEditContent(
    raw: Partial<vscode.DocumentPasteEdit>,
): IWireDocumentPasteEditContent | null {
    const insertText: unknown = raw.insertText;
    if (typeof insertText !== "string" && !(insertText instanceof SnippetString)) return null;
    const additionalEdit: unknown = raw.additionalEdit;
    const operations = additionalEdit instanceof WorkspaceEdit ? serializeWorkspaceEdit(additionalEdit) : undefined;
    if (operations === null) return null;
    return {
        insertText: typeof insertText === "string" ? insertText : { snippet: insertText.value },
        ...(operations === undefined ? {} : { additionalEdit: operations }),
    };
}

/** Upstream `DocumentPasteEditProvider.providePasteEdits`; a broken edit is dropped, the indices of the others stay. */
export function serializeDocumentPasteEdits(
    raw: readonly (Partial<vscode.DocumentPasteEdit> | null | undefined)[],
): IWireDocumentPasteEdit[] {
    return raw.flatMap((edit, index) => {
        if (edit === null || edit === undefined) return [];
        const content = serializeDocumentPasteEditContent(edit);
        if (content === null) return [];
        const title: unknown = edit.title;
        return {
            ...content,
            index,
            ...(typeof title === "string" ? { title } : {}),
            // Upstream `edit.kind ? … : new HierarchicalKind('')`.
            kind: edit.kind?.value ?? "",
            yieldTo: edit.yieldTo?.map((kind) => kind.value) ?? [],
        };
    });
}

/** Edit fields are public and writable, and the host does not re-validate the will-save response. */
export function serializeWillSaveTextEdit(edit: TextEdit): WireTextEdit | null {
    if (edit.newEol !== undefined) {
        return { setEndOfLine: edit.newEol === EndOfLine.CRLF ? 2 : 1 };
    }
    return serializeTextEdit(edit);
}

/** A snippet edit keeps its raw template (upstream's converter); a pure EOL edit becomes `null`. */
function serializeWorkspaceTextEdit(edit: TextEdit | SnippetTextEdit, range: IRange): IWireWorkspaceTextEdit | null {
    if (edit instanceof SnippetTextEdit) {
        // The host's parser drops a `keepWhitespace` that is not a boolean.
        const { keepWhitespace } = edit;
        return {
            range,
            text: edit.snippet.value,
            insertAsSnippet: true,
            ...(keepWhitespace === undefined ? {} : { keepWhitespace }),
        };
    }
    if (edit.newEol !== undefined && edit.newText === "" && edit.range.isEmpty) return null;
    return { range, text: edit.newText };
}

/**
 * The order of operations is kept verbatim: "Move to a new file" creates the file and writes
 * to it right away. An operation where ALL edits turn out broken is a refusal of the whole edit
 * (`null`), as the host's parsing would reject it.
 */
export function serializeWorkspaceEdit(edit: WorkspaceEdit): IWireWorkspaceEditOp[] | null {
    const ops: IWireWorkspaceEditOp[] = [];
    for (const op of edit.operations()) {
        if (op.kind === "text") {
            const edits: IWireWorkspaceTextEdit[] = [];
            let broken = false;
            let setEndOfLine: 1 | 2 | undefined;
            for (const item of op.edits) {
                if (!(item instanceof SnippetTextEdit) && item.newEol !== undefined) {
                    setEndOfLine = item.newEol === EndOfLine.CRLF ? 2 : 1;
                }
                const range = rangeFrom(item.range);
                if (range === null) {
                    broken = true;
                    continue;
                }
                const serialized = serializeWorkspaceTextEdit(item, range);
                if (serialized !== null) edits.push(serialized);
            }
            if (edits.length === 0 && broken) return null;
            ops.push({
                kind: "text",
                resource: op.uri.toString(),
                edits,
                ...(setEndOfLine === undefined ? {} : { setEndOfLine }),
            });
            continue;
        }
        if (op.kind === "rename") {
            ops.push({
                kind: "rename",
                from: op.from.toString(),
                to: op.to.toString(),
                ...(op.options.overwrite === undefined ? {} : { overwrite: op.options.overwrite }),
                ...(op.options.ignoreIfExists === true ? { ignoreIfExists: true } : {}),
            });
            continue;
        }
        if (op.kind === "create") {
            ops.push({
                kind: "create",
                resource: op.uri.toString(),
                ...(op.options.contents === undefined ? {} : { contents: op.options.contents }),
                ...(op.options.contentsBase64 === undefined ? {} : { contentsBase64: op.options.contentsBase64 }),
                ...(op.options.overwrite === undefined ? {} : { overwrite: op.options.overwrite }),
                ...(op.options.ignoreIfExists === true ? { ignoreIfExists: true } : {}),
            });
            continue;
        }
        ops.push({
            kind: "delete",
            resource: op.uri.toString(),
            ...(op.options.ignoreIfNotExists === true ? { ignoreIfNotExists: true } : {}),
        });
    }
    return ops;
}

/**
 * Upstream `IconPath.from`, only the `ThemeIcon` form: whatever has an `id` is one. A `Uri` or `{ light, dark }` stays
 * behind: a terminal draws no images. Plain JS may also leave the icon out.
 */
export function toWireThemeIcon(iconPath: vscode.IconPath | null | undefined): IWireThemeIcon | undefined {
    const icon = iconPath as Partial<vscode.ThemeIcon> | null | undefined;
    return icon?.id === undefined ? undefined : { id: icon.id, color: icon.color?.id };
}
