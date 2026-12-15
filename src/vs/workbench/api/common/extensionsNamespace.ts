import type * as vscode from "vscode";

import { implementsApi } from "./apiSurface.ts";
import type { SubprocessRpc } from "./extHostProtocol.ts";
import { EventEmitter, ExtensionKind, Uri } from "./vscodeTypes.ts";
import { type IWireExtensionDescription, parseWireExtensionCatalog, parseWireExtensionId } from "./wireTypes.ts";

/**
 * Only the host knows the catalog: it arrives via the `extensions.catalog` notification
 * (seeded at handshake, since `getExtension` is called already in `activate()`), and `isActive`
 * is completed by the targeted `extensions.activated`. `exports` never goes over the wire: all
 * extensions live in this subprocess.
 */
export interface IExtensionsNamespace {
    readonly extensions: typeof vscode.extensions;
    /** Filled by the subprocess entry point; the namespace only reads it. */
    readonly exportsById: Map<string, unknown>;
    /** Every catalog, not only composition changes: extension roots are indexed from it before activation. */
    readonly onDidReceiveCatalog: vscode.Event<readonly IWireExtensionDescription[]>;
}

/**
 * Upstream ids served by the diode extension that takes their place: extensions look up the upstream one by id
 * (Svelte, lit-plugin and styled-components configure their tsserver plugins only when they find it). Keys are
 * lowercase. The real upstream extension, if installed, wins.
 */
const EXTENSION_ID_ALIASES: ReadonlyMap<string, string> = new Map([
    ["vscode.typescript-language-features", "diode.diode-lsp-typescript"],
]);

/** An update changes the version and the install folder (`<id>-<version>`); activity is not part of it. */
function identityOf(description: IWireExtensionDescription): readonly unknown[] {
    return [description.id, description.extensionPath, description.packageJSON.version];
}

export function createExtensionsNamespace(rpc: SubprocessRpc): IExtensionsNamespace {
    const exportsById = new Map<string, unknown>();
    /**
     * Objects are rebuilt only on a new catalog: `getExtension(id) ===
     * getExtension(id)`, as upstream (we got burned on `activeTextEditor`).
     */
    let known: readonly vscode.Extension<unknown>[] = [];
    let byLowerId = new Map<string, vscode.Extension<unknown>>();
    /** What `onDidChange` compares: an update keeps the id but brings another manifest and root. */
    let signature = "[]";
    const activeIds = new Set<string>();
    const changeEmitter = new EventEmitter<void>();
    const catalogEmitter = new EventEmitter<readonly IWireExtensionDescription[]>();

    /** A live view, not a snapshot: an extension may hold the reference and ask later. */
    const toExtension = (description: IWireExtensionDescription): vscode.Extension<unknown> => ({
        id: description.id,
        extensionUri: Uri.file(description.extensionPath),
        extensionPath: description.extensionPath,
        packageJSON: description.packageJSON,
        extensionKind: ExtensionKind.UI,
        // Proposed `extensionsAny`: diode has one extension host, nothing comes from another.
        isFromDifferentExtensionHost: false,
        get isActive(): boolean {
            return activeIds.has(description.id);
        },
        get exports(): unknown {
            return exportsById.get(description.id);
        },
        // The host activates it the same way as by an event (dependencies first); the exports are filled here before
        // the host hears about the activation, so they are in place when the request answers.
        activate: async (): Promise<unknown> => {
            if (!activeIds.has(description.id)) await rpc.request("extensions.activate", { id: description.id });
            return exportsById.get(description.id);
        },
    });

    rpc.handleNotification("extensions.catalog", (params) => {
        const parsed = parseWireExtensionCatalog(params);
        if (parsed === null) return;
        const before = signature;
        signature = JSON.stringify(parsed.extensions.map(identityOf));
        known = parsed.extensions.map(toExtension);
        byLowerId = new Map(known.map((e) => [e.id.toLowerCase(), e]));
        // Plus those already seen activated: the catalog may have arrived before `extensions.activated`.
        for (const description of parsed.extensions) {
            if (description.isActive) activeIds.add(description.id);
        }
        for (const id of [...activeIds]) {
            if (!parsed.extensions.some((d) => d.id === id)) activeIds.delete(id);
        }
        // `onDidChange` is about the REGISTRY (install/uninstall/enable/disable/update), as upstream's
        // `deltaExtensions`; it doesn't fire on activation, so activity is not part of the signature.
        if (signature !== before) changeEmitter.fire();
        catalogEmitter.fire(parsed.extensions);
    });

    rpc.handleNotification("extensions.activated", (params) => {
        const id = parseWireExtensionId(params);
        // Stryker disable next-line ConditionalExpression: without the guard `null` itself lands in `activeIds`, and `activeIds.has(<any id>)` doesn't change — the mutant is equivalent, nothing to observe
        if (id === null) return;
        activeIds.add(id);
    });

    const extensions = {
        get all(): readonly vscode.Extension<unknown>[] {
            return known;
        },
        // Proposed `extensionsAny` (the HTML client finds its language participants here): with one extension host,
        // all extensions across hosts are `all`, and `getExtension`'s `includeDifferentExtensionHosts` changes nothing.
        get allAcrossExtensionHosts(): readonly vscode.Extension<void>[] {
            return known as readonly vscode.Extension<void>[];
        },
        // Id case doesn't matter, as in upstream's `ExtensionIdentifier.equals`.
        getExtension: <T = unknown>(extensionId: string): vscode.Extension<T> | undefined => {
            const lowerId = extensionId.toLowerCase();
            return (byLowerId.get(lowerId) ?? byLowerId.get(EXTENSION_ID_ALIASES.get(lowerId) ?? "")) as
                | vscode.Extension<T>
                | undefined;
        },
        onDidChange: changeEmitter.event,
    };

    return {
        extensions: implementsApi<typeof vscode.extensions>()(extensions),
        exportsById,
        onDidReceiveCatalog: catalogEmitter.event,
    };
}
