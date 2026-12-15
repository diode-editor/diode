import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { CancellationTokenSource as HostCancellationTokenSource } from "../../../base/common/cancellation.ts";

import { TerminalLink } from "./terminalLinks.ts";
import { createTerminalNamespace } from "./terminalNamespace.ts";
import { makeStubRpc } from "./testStubRpc.ts";

function setup() {
    const stub = makeStubRpc();
    const ns = createTerminalNamespace(stub.rpc);
    const sent = (method: string): unknown[] => stub.notifies.filter((n) => n.method === method).map((n) => n.params);
    const provide = (id: number, line: string, token?: HostCancellationTokenSource): Promise<unknown> =>
        stub.callRequest("terminal.provideLinks", { id, line }, token?.token);
    const activate = (id: number, linkId: number): void => {
        stub.fire("terminal.activateLink", { id, linkId });
    };
    return { stub, ns, sent, provide, activate };
}

/** Links of `TICKET-<n>` matches, each with the ticket as its own extra field (as js-debug's `target`). */
function ticketProvider(handled: unknown[] = []): vscode.TerminalLinkProvider<TerminalLink & { ticket: string }> {
    return {
        provideTerminalLinks: (context) =>
            [...context.line.matchAll(/TICKET-\d+/g)].map((match) =>
                Object.assign(new TerminalLink(match.index, match[0].length, `Open ${match[0]}`), { ticket: match[0] }),
            ),
        handleTerminalLink: (link) => {
            handled.push(link);
        },
    };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("window.registerTerminalLinkProvider", () => {
    it("the first provider starts the host's link provider, the last one's dispose stops it, once", () => {
        const { ns, sent } = setup();
        const first = ns.registerLinkProvider(ticketProvider());
        const second = ns.registerLinkProvider(ticketProvider());
        expect(sent("terminal.startLinkProvider")).toStrictEqual([null]);
        first.dispose();
        expect(sent("terminal.stopLinkProvider")).toStrictEqual([]);
        second.dispose();
        second.dispose();
        first.dispose();
        expect(sent("terminal.stopLinkProvider")).toStrictEqual([null]);
        ns.registerLinkProvider(ticketProvider());
        expect(sent("terminal.startLinkProvider")).toStrictEqual([null, null]);
    });
});

describe("terminal.provideLinks — the host asks for the links of a line", () => {
    it("every provider's links in registration order, each with its own id and the tooltip as the label", async () => {
        const { stub, ns, provide } = setup();
        stub.fire("terminal.opened", { id: 7, name: "bash", launch: {} });
        ns.registerLinkProvider(ticketProvider());
        ns.registerLinkProvider({
            provideTerminalLinks: () => [{ startIndex: 0, length: 3 }],
            handleTerminalLink: () => undefined,
        });
        await expect(provide(7, "see TICKET-42 and TICKET-7")).resolves.toStrictEqual([
            { id: 1, startIndex: 4, length: 9, label: "Open TICKET-42" },
            { id: 2, startIndex: 18, length: 8, label: "Open TICKET-7" },
            { id: 3, startIndex: 0, length: 3 },
        ]);
        // Ids never repeat, across requests and terminals.
        await expect(provide(7, "TICKET-1")).resolves.toStrictEqual([
            { id: 4, startIndex: 0, length: 8, label: "Open TICKET-1" },
            { id: 5, startIndex: 0, length: 3 },
        ]);
    });

    it("the context's terminal is the extension's own object: the one createTerminal returned", async () => {
        const { stub, ns, provide } = setup();
        const terminal = ns.createTerminal({ name: "Debug" });
        stub.fire("terminal.opened", { id: 3, extHostId: 1, name: "Debug", launch: {} });
        const contexts: vscode.TerminalLinkContext[] = [];
        ns.registerLinkProvider({
            provideTerminalLinks: (context) => {
                contexts.push(context);
                return [];
            },
            handleTerminalLink: () => undefined,
        });
        await expect(provide(3, "http://localhost:4000")).resolves.toStrictEqual([]);
        expect(contexts).toHaveLength(1);
        expect(contexts[0].terminal).toBe(terminal);
        expect(contexts[0].terminal).toBe(ns.terminals[0]);
        expect(contexts[0].line).toBe("http://localhost:4000");
    });

    it("an unknown terminal, a malformed request, null or undefined from a provider: no links", async () => {
        const { stub, ns, provide } = setup();
        const asked: string[] = [];
        ns.registerLinkProvider({
            provideTerminalLinks: (context) => {
                asked.push(context.line);
                return null;
            },
            handleTerminalLink: () => undefined,
        });
        ns.registerLinkProvider({ provideTerminalLinks: () => undefined, handleTerminalLink: () => undefined });
        await expect(provide(9, "x")).resolves.toStrictEqual([]);
        await expect(stub.callRequest("terminal.provideLinks", { id: "9", line: "x" })).resolves.toStrictEqual([]);
        expect(asked).toStrictEqual([]);
        stub.fire("terminal.opened", { id: 9, name: "bash", launch: {} });
        await expect(provide(9, "x")).resolves.toStrictEqual([]);
        expect(asked).toStrictEqual(["x"]);
    });

    it("a failing provider fails the whole request, as upstream", async () => {
        const { stub, ns, provide } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        ns.registerLinkProvider(ticketProvider());
        ns.registerLinkProvider({
            provideTerminalLinks: () => Promise.reject(new Error("boom")),
            handleTerminalLink: () => undefined,
        });
        await expect(provide(1, "TICKET-1")).rejects.toThrow("boom");
    });

    it("a newer request for the terminal cancels the pending one: its token fires and it answers []", async () => {
        const { stub, ns, provide } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        stub.fire("terminal.opened", { id: 2, name: "zsh", launch: {} });
        const tokens: vscode.CancellationToken[] = [];
        const hanging = Promise.withResolvers<vscode.TerminalLink[]>();
        ns.registerLinkProvider({
            provideTerminalLinks: (context, token) => {
                tokens.push(token);
                return context.line === "slow" ? hanging.promise : [new TerminalLink(0, 1)];
            },
            handleTerminalLink: () => undefined,
        });
        const slow = provide(1, "slow");
        // Another terminal's request leaves it alone.
        await expect(provide(2, "fast")).resolves.toStrictEqual([{ id: 1, startIndex: 0, length: 1 }]);
        expect(tokens[0].isCancellationRequested).toBe(false);
        await expect(provide(1, "fast")).resolves.toStrictEqual([{ id: 2, startIndex: 0, length: 1 }]);
        expect(tokens[0].isCancellationRequested).toBe(true);
        await expect(slow).resolves.toStrictEqual([]);
        // Its late answer changes nothing.
        hanging.resolve([new TerminalLink(0, 4)]);
        await expect(provide(2, "fast")).resolves.toStrictEqual([{ id: 3, startIndex: 0, length: 1 }]);
    });

    it("the host cancelling the request cancels the providers' token", async () => {
        const { stub, ns, provide } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        let token: vscode.CancellationToken | undefined;
        ns.registerLinkProvider({
            provideTerminalLinks: (_context, t) => {
                token = t;
                return new Promise<never>(() => undefined);
            },
            handleTerminalLink: () => undefined,
        });
        const source = new HostCancellationTokenSource();
        const result = provide(1, "x", source);
        expect(token?.isCancellationRequested).toBe(false);
        source.cancel();
        expect(token?.isCancellationRequested).toBe(true);
        await expect(result).resolves.toStrictEqual([]);
    });
});

describe("terminal.activateLink — Ctrl+click on a link", () => {
    it("hands the provider the very link object it returned", async () => {
        const { stub, ns, provide, activate } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        const handled: unknown[] = [];
        const provider = ticketProvider(handled);
        const provided: unknown[] = [];
        const original = provider.provideTerminalLinks.bind(provider);
        provider.provideTerminalLinks = async (context, token) => {
            const links = await original(context, token);
            provided.push(...(links ?? []));
            return links;
        };
        ns.registerLinkProvider(provider);
        await provide(1, "TICKET-1 TICKET-2");
        activate(1, 2);
        await flushMicrotasks();
        expect(handled).toHaveLength(1);
        expect(handled[0]).toBe(provided[1]);
        expect(handled[0]).toMatchObject({ ticket: "TICKET-2" });
    });

    it("an unknown link, another terminal's link, a link of a replaced answer or a malformed message: nothing", async () => {
        const { stub, ns, provide, activate } = setup();
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        stub.fire("terminal.opened", { id: 2, name: "zsh", launch: {} });
        const handled: unknown[] = [];
        ns.registerLinkProvider(ticketProvider(handled));
        await provide(1, "TICKET-1");
        activate(1, 99);
        activate(2, 1);
        stub.fire("terminal.activateLink", { id: 1, linkId: "1" });
        await provide(1, "TICKET-2");
        activate(1, 1);
        await flushMicrotasks();
        expect(handled).toStrictEqual([]);
        expect(logged).not.toHaveBeenCalled();
        activate(1, 2);
        await flushMicrotasks();
        expect(handled).toHaveLength(1);
    });

    it("a failed answer drops the previous answer's links too", async () => {
        const { stub, ns, provide, activate } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        const handled: unknown[] = [];
        ns.registerLinkProvider({
            provideTerminalLinks: (context) =>
                context.line === "boom" ? Promise.reject(new Error("boom")) : [new TerminalLink(0, 1)],
            handleTerminalLink: (link) => {
                handled.push(link);
            },
        });
        await expect(provide(1, "x")).resolves.toStrictEqual([{ id: 1, startIndex: 0, length: 1 }]);
        await expect(provide(1, "boom")).rejects.toThrow("boom");
        activate(1, 1);
        await flushMicrotasks();
        expect(handled).toStrictEqual([]);
    });

    it("a throwing or rejecting handler goes to the log, not out of the subprocess", async () => {
        const { stub, ns, provide, activate } = setup();
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        let calls = 0;
        ns.registerLinkProvider({
            provideTerminalLinks: () => [new TerminalLink(0, 1)],
            handleTerminalLink: () => {
                calls++;
                if (calls === 1) throw new Error("sync boom");
                return Promise.reject(new Error("async boom"));
            },
        });
        await provide(1, "x");
        expect(() => {
            activate(1, 1);
        }).not.toThrow();
        activate(1, 1);
        await vi.waitFor(() => {
            expect(logged).toHaveBeenCalledTimes(2);
        });
        expect(logged.mock.calls[0][0]).toContain("handleTerminalLink failed: Error: sync boom");
        expect(logged.mock.calls[1][0]).toContain("async boom");
    });
});

describe("terminal.closed", () => {
    it("drops the terminal's links and cancels its pending request", async () => {
        const { stub, ns, provide, activate } = setup();
        stub.fire("terminal.opened", { id: 1, name: "bash", launch: {} });
        stub.fire("terminal.opened", { id: 2, name: "zsh", launch: {} });
        const handled: unknown[] = [];
        const tokens: vscode.CancellationToken[] = [];
        ns.registerLinkProvider({
            provideTerminalLinks: (context, token) => {
                tokens.push(token);
                return context.line === "slow" ? new Promise<never>(() => undefined) : [new TerminalLink(0, 1)];
            },
            handleTerminalLink: (link) => {
                handled.push(link);
            },
        });
        await provide(1, "x");
        const slow = provide(2, "slow");
        stub.fire("terminal.closed", { id: 1, reason: "process" });
        stub.fire("terminal.closed", { id: 2, reason: "process" });
        expect(tokens[1].isCancellationRequested).toBe(true);
        await expect(slow).resolves.toStrictEqual([]);
        activate(1, 1);
        await flushMicrotasks();
        expect(handled).toStrictEqual([]);
    });
});

describe("vscode.TerminalLink", () => {
    it("keeps its arguments", () => {
        const fields = ({ startIndex, length, tooltip }: TerminalLink) => ({ startIndex, length, tooltip });
        expect(fields(new TerminalLink(0, 1))).toStrictEqual({ startIndex: 0, length: 1, tooltip: undefined });
        expect(fields(new TerminalLink(3, 2, "tip"))).toStrictEqual({ startIndex: 3, length: 2, tooltip: "tip" });
    });

    it("throws on a negative or non-number start, a length below 1 or a non-string tooltip", () => {
        expect(() => new TerminalLink(-1, 1)).toThrow("Illegal argument: startIndex");
        expect(() => new TerminalLink("0" as never, 1)).toThrow("Illegal argument: startIndex");
        expect(() => new TerminalLink(0, 0)).toThrow("Illegal argument: length");
        expect(() => new TerminalLink(0, "1" as never)).toThrow("Illegal argument: length");
        expect(() => new TerminalLink(0, 1, 5 as never)).toThrow("Illegal argument: tooltip");
    });
});
