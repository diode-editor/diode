import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { drain } from "../../../../../../TestUtils/scriptedShell.ts";
import type { ILogger } from "../../../../../platform/log/common/iLogger.ts";
import type { HostRpc, SubprocessRpc } from "../../../../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import { TerminalLink } from "../../../../api/common/terminalLinks.ts";
import { createTerminalNamespace } from "../../../../api/common/terminalNamespace.ts";
import { TerminalLinkProviderService } from "../../../../contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";

import { TerminalCustomer } from "./terminalCustomer.ts";

function setup() {
    const registry = new TerminalLinkProviderService();
    const customer = new TerminalCustomer(undefined, undefined, registry);
    const [a, b] = createInProcessChannelPair();
    const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
    const subRpc = new RpcEndpoint(b) as unknown as SubprocessRpc;
    const ns = createTerminalNamespace(subRpc);
    const warnings: unknown[][] = [];
    const logger = { warn: (...args: unknown[]) => warnings.push(args) } as unknown as ILogger;
    const attached = customer.attach({ rpc: hostRpc, logger });
    // The host announces a terminal, as it does for every instance.
    hostRpc.notify("terminal.opened", { id: 5, name: "bash", launch: {} });
    const provider = () => [...registry.linkProviders];
    return { registry, ns, attached, warnings, provider, hostRpc };
}

function tickets(handled: unknown[] = []): vscode.TerminalLinkProvider {
    return {
        provideTerminalLinks: (context) =>
            [...context.line.matchAll(/TICKET-\d+/g)].map(
                (match) => new TerminalLink(match.index, match[0].length, "Open ticket"),
            ),
        handleTerminalLink: (link) => {
            handled.push(link);
        },
    };
}

describe("terminal link providers — over the wire", () => {
    it("the extension's first provider registers one host provider; the last dispose takes it back", async () => {
        const h = setup();
        expect(h.provider()).toStrictEqual([]);
        const first = h.ns.registerLinkProvider(tickets());
        const second = h.ns.registerLinkProvider(tickets());
        await drain();
        expect(h.provider()).toHaveLength(1);
        first.dispose();
        await drain();
        expect(h.provider()).toHaveLength(1);
        second.dispose();
        await drain();
        expect(h.provider()).toStrictEqual([]);
    });

    it("a host without the link registry leaves the extension's provider unanswered, not throwing", async () => {
        const [a, b] = createInProcessChannelPair();
        const warnings: unknown[][] = [];
        const logger = {
            trace: () => undefined,
            warn: (...args: unknown[]) => warnings.push(args),
        } as unknown as ILogger;
        const hostRpc = new RpcEndpoint(a, logger) as unknown as HostRpc;
        new TerminalCustomer(undefined).attach({ rpc: hostRpc, logger });
        createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc).registerLinkProvider(tickets());
        await drain();
        expect(warnings).toStrictEqual([['no handler for notification "terminal.startLinkProvider"']]);
    });

    it("the subprocess dying takes its provider away", async () => {
        const h = setup();
        h.ns.registerLinkProvider(tickets());
        await drain();
        expect(h.provider()).toHaveLength(1);
        h.attached.dispose();
        expect(h.provider()).toStrictEqual([]);
    });

    it("the host's question reaches the extension; Ctrl+click hands its own link object back", async () => {
        const h = setup();
        const handled: unknown[] = [];
        h.ns.registerLinkProvider(tickets(handled));
        await drain();
        const links = await h.provider()[0].provideLinks(5, "see TICKET-42");
        expect(links.map(({ activate: _activate, ...link }) => link)).toStrictEqual([
            { startIndex: 4, length: 9, label: "Open ticket" },
        ]);
        links[0].activate();
        await drain();
        expect(handled).toHaveLength(1);
        expect(handled[0]).toBeInstanceOf(TerminalLink);
        expect(handled[0]).toMatchObject({ startIndex: 4, length: 9 });
    });

    it("malformed links from the extension are dropped; a link without a tooltip has no label", async () => {
        const h = setup();
        h.ns.registerLinkProvider({
            provideTerminalLinks: () => [
                { startIndex: 0, length: 0 },
                { startIndex: "1", length: 2 } as unknown as vscode.TerminalLink,
                { startIndex: 2, length: 3 },
            ],
            handleTerminalLink: () => undefined,
        });
        await drain();
        const links = await h.provider()[0].provideLinks(5, "abcdef");
        expect(links.map(({ activate: _activate, ...link }) => link)).toStrictEqual([
            { startIndex: 2, length: 3, label: undefined },
        ]);
    });

    it("a failing provider: no links and one warning line, no rejection", async () => {
        const h = setup();
        h.ns.registerLinkProvider({
            provideTerminalLinks: () => {
                throw new Error("boom");
            },
            handleTerminalLink: () => undefined,
        });
        await drain();
        await expect(h.provider()[0].provideLinks(5, "x")).resolves.toStrictEqual([]);
        expect(h.warnings).toHaveLength(1);
        expect(h.warnings[0]).toHaveLength(1);
        expect(h.warnings[0][0]).toMatch(/^terminal\.provideLinks failed: .*boom/);
    });
});
