import type * as vscode from "vscode";

import type { ICoreDocumentSymbol } from "../../../editor/common/languages/iDocumentSymbolSource.ts";

import { TestItemImpl } from "./extHostTestItem.ts";
import { fullTestId } from "./extHostTestRun.ts";
import { toVscodeRange } from "./extHostTypeConverters.ts";
import { DocumentLink, Location, Position, Range, SymbolInformation, Uri } from "./vscodeTypes.ts";
import type { IWireExecutedDocumentLink } from "./wireTypes.ts";
import type { IDocumentReference } from "./workspaceNamespace.ts";

type ApiCommandHandler = (...args: unknown[]) => unknown;

export interface IApiCommandsDeps {
    showTextDocument(uri: vscode.Uri, options?: vscode.TextDocumentShowOptions): Thenable<unknown>;
    openExternal(target: vscode.Uri): Thenable<boolean>;
    /** Upstream `createModelReference`: the document for one command, released when it is done. */
    referenceDocument(uri: vscode.Uri): Promise<IDocumentReference>;
    executeCompletionItemProvider(
        document: vscode.TextDocument,
        position: vscode.Position,
        triggerCharacter: string | undefined,
        itemResolveCount: number | undefined,
    ): Promise<vscode.CompletionList>;
    executeCodeActionProvider(
        document: vscode.TextDocument,
        range: vscode.Range,
        kind: string | undefined,
        itemResolveCount: number | undefined,
    ): Promise<(vscode.CodeAction | vscode.Command)[]>;
    executeHoverProvider(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover[]>;
    executeDocumentSymbolProvider(document: vscode.TextDocument): Promise<ICoreDocumentSymbol[]>;
    /** The core's own command, bypassing the API commands. */
    executeHostCommand(id: string, args: readonly unknown[]): Thenable<unknown>;
}

/** Registered locally, never sent to the host registry (upstream's `registerCommand(false, …)`). */
export function createApiCommands(deps: IApiCommandsDeps): ReadonlyMap<string, ApiCommandHandler> {
    return new Map<string, ApiCommandHandler>([
        ["vscode.open", (...args) => open(deps, args)],
        ["vscode.diff", (...args) => diff(deps, args)],
        ["vscode.executeLinkProvider", (...args) => executeLinkProvider(deps, args)],
        ["vscode.executeCompletionItemProvider", (...args) => executeCompletionItemProvider(deps, args)],
        ["vscode.executeCodeActionProvider", (...args) => executeCodeActionProvider(deps, args)],
        // Upstream's `recursive` only stops an `exclusive` selector from hiding the others; ours never hides them.
        ...["vscode.executeHoverProvider", "vscode.experimental.executeHoverProvider_recursive"].map(
            (id): [string, ApiCommandHandler] => [id, (...args) => executeHoverProvider(deps, id, args)],
        ),
        ["vscode.executeDocumentSymbolProvider", (...args) => executeDocumentSymbolProvider(deps, args)],
        ["vscode.revealTestInExplorer", (...args) => revealTestInExplorer(deps, args)],
    ]);
}

/**
 * `command:` silently does nothing (upstream doesn't let commands run from here).
 * Deviation: with options upstream would open http(s) in an editor; we have no web editor,
 * so the link always goes outside and `label` is ignored.
 */
async function open(deps: IApiCommandsDeps, args: readonly unknown[]): Promise<void> {
    const [uriOrString, columnOrOptions, label] = args;
    const validate = validatorOf("vscode.open");
    validate("uriOrString", uriOrString, Uri.isUri(uriOrString) || isHttpString(uriOrString));
    validate(
        "columnOrOptions",
        columnOrOptions,
        columnOrOptions === undefined || typeof columnOrOptions === "number" || typeof columnOrOptions === "object",
    );
    validate("label", label, label === undefined || typeof label === "string");

    const resource = typeof uriOrString === "string" ? Uri.parse(uriOrString) : (uriOrString as vscode.Uri);
    if (resource.scheme === "command") return;
    if (resource.scheme === "http" || resource.scheme === "https") {
        await deps.openExternal(resource);
        return;
    }
    // Upstream turns `null`/`0` into "no column" (`!v ? v`) and a numeric column into options.
    const showOptions = !columnOrOptions
        ? undefined
        : typeof columnOrOptions === "number"
          ? { viewColumn: columnOrOptions as vscode.ViewColumn }
          : (columnOrOptions as vscode.TextDocumentShowOptions);
    await deps.showTextDocument(resource, showOptions);
}

/** Upstream's argument checks, then the core's `vscode.diff` (upstream's `_workbench.diff`) opens the pair. */
async function diff(deps: IApiCommandsDeps, args: readonly unknown[]): Promise<void> {
    const [left, right, title, columnOrOptions] = args;
    const validate = validatorOf("vscode.diff");
    validate("left", left, Uri.isUri(left));
    validate("right", right, Uri.isUri(right));
    validate("title", title, isOptional(title, "string"));
    validate("columnOrOptions", columnOrOptions, columnOrOptions === undefined || typeof columnOrOptions === "object");
    await deps.executeHostCommand("vscode.diff", args);
}

function isHttpString(value: unknown): boolean {
    return typeof value === "string" && /^https?:/i.test(value);
}

/** Upstream's argument checks, then the core's `_executeLinkProvider`: the built-in URL detector lives there. */
async function executeLinkProvider(deps: IApiCommandsDeps, args: readonly unknown[]): Promise<vscode.DocumentLink[]> {
    const [uri, linkResolveCount] = args;
    const validate = validatorOf("vscode.executeLinkProvider");
    validate("uri", uri, Uri.isUri(uri));
    validate("linkResolveCount", linkResolveCount, isOptional(linkResolveCount, "number"));
    const links = (await deps.executeHostCommand("_executeLinkProvider", [
        uri,
        linkResolveCount,
    ])) as readonly IWireExecutedDocumentLink[];
    return links.map(toDocumentLink);
}

/** Upstream `DocumentLink.to`: a target that does not parse is dropped, the link stays. */
function toDocumentLink({ range, target, tooltip }: IWireExecutedDocumentLink): vscode.DocumentLink {
    const link = new DocumentLink(toVscodeRange(range), parseLinkTarget(target));
    link.tooltip = tooltip;
    return link;
}

function parseLinkTarget(target: string | undefined): vscode.Uri | undefined {
    try {
        // Stryker disable next-line ConditionalExpression: equivalent: a strict parse of `undefined` throws and lands in the catch below
        if (target !== undefined) return Uri.parse(target, true);
    } catch {
        // Upstream ignores it too.
    }
    return undefined;
}

/** For one command, as upstream's `createModelReference`: the command works on a file nobody opened. */
async function withDocument<T>(
    deps: IApiCommandsDeps,
    uri: unknown,
    run: (document: vscode.TextDocument) => Promise<T>,
): Promise<T> {
    const reference = await deps.referenceDocument(uri as vscode.Uri);
    try {
        return await run(reference.document);
    } finally {
        reference.dispose();
    }
}

async function executeCompletionItemProvider(
    deps: IApiCommandsDeps,
    args: readonly unknown[],
): Promise<vscode.CompletionList> {
    const [uri, position, triggerCharacter, itemResolveCount] = args;
    const validate = validatorOf("vscode.executeCompletionItemProvider");
    validate("uri", uri, Uri.isUri(uri));
    validate("position", position, position instanceof Position);
    validate("triggerCharacter", triggerCharacter, isOptional(triggerCharacter, "string"));
    validate("itemResolveCount", itemResolveCount, isOptional(itemResolveCount, "number"));
    return withDocument(deps, uri, (document) =>
        deps.executeCompletionItemProvider(
            document,
            position as vscode.Position,
            (triggerCharacter ?? undefined) as string | undefined,
            (itemResolveCount ?? undefined) as number | undefined,
        ),
    );
}

async function executeCodeActionProvider(
    deps: IApiCommandsDeps,
    args: readonly unknown[],
): Promise<(vscode.CodeAction | vscode.Command)[]> {
    const [uri, rangeOrSelection, kind, itemResolveCount] = args;
    const validate = validatorOf("vscode.executeCodeActionProvider");
    validate("uri", uri, Uri.isUri(uri));
    validate("rangeOrSelection", rangeOrSelection, rangeOrSelection instanceof Range);
    validate("kind", kind, isOptional(kind, "string"));
    validate("itemResolveCount", itemResolveCount, isOptional(itemResolveCount, "number"));
    return withDocument(deps, uri, (document) =>
        deps.executeCodeActionProvider(
            document,
            rangeOrSelection as vscode.Range,
            (kind ?? undefined) as string | undefined,
            (itemResolveCount ?? undefined) as number | undefined,
        ),
    );
}

async function executeHoverProvider(
    deps: IApiCommandsDeps,
    command: string,
    args: readonly unknown[],
): Promise<vscode.Hover[]> {
    const [uri, position] = args;
    const validate = validatorOf(command);
    validate("uri", uri, Uri.isUri(uri));
    validate("position", position, position instanceof Position);
    return withDocument(deps, uri, (document) => deps.executeHoverProvider(document, position as vscode.Position));
}

/** Upstream: no symbols is `undefined`, not an empty list. */
async function executeDocumentSymbolProvider(
    deps: IApiCommandsDeps,
    args: readonly unknown[],
): Promise<vscode.SymbolInformation[] | undefined> {
    const [uri] = args;
    validatorOf("vscode.executeDocumentSymbolProvider")("uri", uri, Uri.isUri(uri));
    const symbols = await withDocument(deps, uri, (document) => deps.executeDocumentSymbolProvider(document));
    if (symbols.length === 0) return undefined;
    return symbols.map((symbol) => MergedInfo.to(symbol, uri as vscode.Uri));
}

/** Upstream's `MergedInfo`: a `SymbolInformation` that is also a `DocumentSymbol`, so either reading works. */
class MergedInfo extends SymbolInformation implements vscode.DocumentSymbol {
    public static to(symbol: ICoreDocumentSymbol, uri: vscode.Uri): MergedInfo {
        const info = new MergedInfo(
            symbol.name,
            symbol.kind,
            symbol.containerName ?? "",
            new Location(uri, toVscodeRange(symbol.range)),
        );
        info.detail = symbol.detail;
        info.range = info.location.range;
        info.selectionRange = toVscodeRange(symbol.selectionRange);
        info.children = symbol.children.map((child) => MergedInfo.to(child, uri));
        return info;
    }

    public detail!: string;
    public range!: vscode.Range;
    public selectionRange!: vscode.Range;
    public children!: vscode.DocumentSymbol[];
}

/**
 * Upstream's `ApiCommandArgument.TestItem`: the item travels as its full id, and the core's `_revealTestInExplorer`
 * opens the Testing view on it. cmake-tools' CMake: Reveal Test Explorer reveals its first CTest test this way.
 */
async function revealTestInExplorer(deps: IApiCommandsDeps, args: readonly unknown[]): Promise<void> {
    const [item] = args;
    validatorOf("vscode.revealTestInExplorer")("testItem", item, item instanceof TestItemImpl);
    const test = item as TestItemImpl;
    await deps.executeHostCommand("_revealTestInExplorer", [fullTestId(test, TestItemImpl.apiOf(test).controllerId)]);
}

/** Upstream's `ApiCommandArgument.optional()`: `null` passes too. */
function isOptional(value: unknown, type: "string" | "number"): boolean {
    return value === undefined || value === null || typeof value === type;
}

/** Refusal worded exactly as upstream (`ExtHostCommands.registerApiCommand`). */
function validatorOf(command: string): (name: string, value: unknown, valid: boolean) => void {
    return (name, value, valid) => {
        if (valid) return;
        const received =
            typeof value === "object"
                ? JSON.stringify(value, null, "\t")
                : String(value as string | number | boolean | undefined);
        throw new Error(`Invalid argument '${name}' when running '${command}', received: ${received} `);
    };
}
