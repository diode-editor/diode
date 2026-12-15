import type * as vscode from "vscode";

import { describeRejection } from "../../../base/common/describeRejection.ts";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import { parseWireTerminalActivateLink, parseWireTerminalProvideLinks } from "./terminalWireParsers.ts";
import { CancellationTokenSource, DisposableImpl } from "./vscodeTypes.ts";
import type { IWireTerminalLink } from "./wireTypes.ts";

/** Upstream `TerminalLink` (here, not in `vscodeTypes.ts`: that module is shared with the core bundle); a bad argument throws upstream's `illegalArgument` error. */
export class TerminalLink implements vscode.TerminalLink {
    public constructor(
        public startIndex: number,
        public length: number,
        public tooltip?: string,
    ) {
        if (typeof startIndex !== "number" || startIndex < 0) throw new Error("Illegal argument: startIndex");
        if (typeof length !== "number" || length < 1) throw new Error("Illegal argument: length");
        if (tooltip !== undefined && typeof tooltip !== "string") throw new Error("Illegal argument: tooltip");
    }
}

/** The link object the provider returned, kept for `handleTerminalLink`: extensions read their own fields off it. */
interface ICachedLink {
    readonly provider: vscode.TerminalLinkProvider;
    readonly link: vscode.TerminalLink;
}

export interface ITerminalLinks {
    registerLinkProvider(provider: vscode.TerminalLinkProvider): vscode.Disposable;
    /** `terminal.closed`: the terminal's links are dropped and its pending request is cancelled. */
    close(id: number): void;
}

/**
 * Upstream `ExtHostTerminalService.registerLinkProvider`/`$provideLinks`/`$activateLink`. Every request for a
 * terminal replaces its cached links: a link id is valid until the next request for the same terminal.
 */
export function createTerminalLinks(
    rpc: SubprocessRpc,
    terminalOf: (id: number) => vscode.Terminal | undefined,
): ITerminalLinks {
    const providers = new Set<vscode.TerminalLinkProvider>();
    const cache = new Map<number, Map<number, ICachedLink>>();
    /** Per terminal: a newer request cancels the pending one. */
    const pending = new Map<number, CancellationTokenSource>();
    let nextLinkId = 1;

    rpc.handleRequest("terminal.provideLinks", async (params, token): Promise<IWireTerminalLink[]> => {
        const request = parseWireTerminalProvideLinks(params);
        const terminal = request === null ? undefined : terminalOf(request.id);
        if (request === null || terminal === undefined) return [];
        const { id, line } = request;
        cache.delete(id);
        pending.get(id)?.cancel();
        const source = new CancellationTokenSource();
        pending.set(id, source);
        const cancelled = new Promise<undefined>((resolve) => {
            source.token.onCancellationRequested(() => {
                resolve(undefined);
            });
        });
        const subscription = token.onCancellationRequested(() => {
            source.cancel();
        });
        const context: vscode.TerminalLinkContext = { terminal, line };
        try {
            const provided = await Promise.race([
                Promise.all(
                    [...providers].map(async (provider) => ({
                        provider,
                        links: (await provider.provideTerminalLinks(context, source.token)) ?? [],
                    })),
                ),
                cancelled,
            ]);
            if (provided === undefined) return [];
            const links = new Map<number, ICachedLink>();
            const result: IWireTerminalLink[] = [];
            for (const { provider, links: providerLinks } of provided) {
                for (const link of providerLinks) {
                    const linkId = nextLinkId++;
                    links.set(linkId, { provider, link });
                    result.push({
                        id: linkId,
                        startIndex: link.startIndex,
                        length: link.length,
                        ...(link.tooltip !== undefined ? { label: link.tooltip } : {}),
                    });
                }
            }
            cache.set(id, links);
            return result;
        } finally {
            subscription.dispose();
            if (pending.get(id) === source) pending.delete(id);
            source.dispose();
        }
    });

    rpc.handleNotification("terminal.activateLink", (params) => {
        const request = parseWireTerminalActivateLink(params);
        const cached = request === null ? undefined : cache.get(request.id)?.get(request.linkId);
        if (cached === undefined) return;
        // A throw and a rejection alike: the subprocess logs them and goes on.
        void Promise.resolve()
            .then(() => cached.provider.handleTerminalLink(cached.link))
            .catch((error: unknown) => {
                console.error(`[ext-host] handleTerminalLink failed: ${describeRejection(error)}`);
            });
    });

    return {
        registerLinkProvider(provider: vscode.TerminalLinkProvider): vscode.Disposable {
            providers.add(provider);
            if (providers.size === 1) rpc.notify("terminal.startLinkProvider", null);
            return new DisposableImpl(() => {
                // Upstream tells the host again on a repeated dispose; once is enough.
                if (!providers.delete(provider)) return;
                if (providers.size === 0) rpc.notify("terminal.stopLinkProvider", null);
            });
        },
        close(id: number): void {
            cache.delete(id);
            pending.get(id)?.cancel();
        },
    };
}
