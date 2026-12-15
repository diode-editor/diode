import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { feed, terminalWidgetDriver } from "../../../TestUtils/terminalLinks.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../TestUtils/timing.ts";
import type { HostRpc, SubprocessRpc } from "../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../api/common/rpcEndpoint.ts";
import { TerminalLink } from "../api/common/terminalLinks.ts";
import { createTerminalNamespace } from "../api/common/terminalNamespace.ts";
import { TerminalEditorServiceDIToken } from "../contrib/terminal/browser/terminalEditorService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySession } from "../contrib/terminal/node/extensionPtySession.ts";
import { TerminalLinkProviderServiceDIToken } from "../contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { TerminalCustomer } from "../services/extensions/node/customers/terminalCustomer.ts";

describe("Workbench — terminal links of extensions, edges", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function boot(settings: Record<string, unknown> = {}) {
        ws = createTempWorkspace({ prefix: "diode-terminal-ext-links-", files: { "src/a.ts": "x\n" } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            configurationService: createTestConfigurationService(settings),
        });
        const customer = new TerminalCustomer(
            undefined,
            undefined,
            h.container.get(TerminalLinkProviderServiceDIToken),
        );
        const spawn = () => {
            const [a, b] = createInProcessChannelPair();
            const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
            const ns = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
            const attached = customer.attach({ rpc: hostRpc, logger: undefined });
            return { hostRpc, ns, attached };
        };
        const first = spawn();
        const asked: string[] = [];
        const activated: string[] = [];
        const tickets: vscode.TerminalLinkProvider<TerminalLink & { ticket: string }> = {
            provideTerminalLinks: (context) => {
                asked.push(context.line);
                return [...context.line.matchAll(/TICKET-\d+/g)].map((match) =>
                    Object.assign(new TerminalLink(match.index, match[0].length, "Open ticket"), { ticket: match[0] }),
                );
            },
            handleTerminalLink: (link) => {
                activated.push(link.ticket);
            },
        };
        return { ...first, spawn, asked, activated, tickets, ...terminalWidgetDriver(h) };
    }

    async function terminalWith(hostRpcs: HostRpc[], output: string, cols = 80) {
        const session = new ExtensionPtySession({
            cols,
            rows: 10,
            name: "links",
            onInput: () => undefined,
            onResize: () => undefined,
        });
        await session.xtermReady;
        const instance = h.container.get(TerminalServiceDIToken).createInstance({ session, cwd: ws.dir });
        for (const rpc of hostRpcs) rpc.notify("terminal.opened", { id: instance.id, name: "links", launch: {} });
        h.commands.execute("workbench.action.terminal.toggleTerminal");
        h.testApp.render();
        await feed(session, output);
        return { session, instance };
    }

    it("a provider registered after the line was hovered gets its link shown on the next hover", async () => {
        const t = boot();
        await terminalWith([t.hostRpc], "see TICKET-42 now\r\n");
        const view = t.widget();
        t.mouse(view, 6, 0, "move");
        await settle(50);
        expect(t.underlined(view, 0)).toBe("");
        t.ns.registerLinkProvider(t.tickets);
        await settle(30);
        t.mouse(view, 7, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("    _________");
        });
    });

    it("after the last provider is disposed the link is gone", async () => {
        const t = boot();
        const reg = t.ns.registerLinkProvider(t.tickets);
        await terminalWith([t.hostRpc], "see TICKET-42 now\r\n");
        const view = t.widget();
        t.mouse(view, 6, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("    _________");
        });
        reg.dispose();
        await settle(30);
        t.mouse(view, 0, 0, "move");
        t.mouse(view, 7, 0, "move");
        await settle(50);
        expect(t.underlined(view, 0)).toBe("");
        t.ctrlClick(view, 7, 0);
        await settle(30);
        expect(t.activated).toStrictEqual([]);
    });

    it("a failing provider leaves the file link on the same line working", async () => {
        const t = boot();
        t.ns.registerLinkProvider({
            provideTerminalLinks: () => Promise.reject(new Error("boom")),
            handleTerminalLink: () => undefined,
        });
        await terminalWith([t.hostRpc], "src/a.ts\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.ctrlClick(view, 2, 0);
        await vi.waitFor(() => {
            expect(h.container.get(EditorServiceDIToken).getActiveEditor()).not.toBeNull();
        });
    });

    it("an empty line and a line over 2000 characters ask nothing", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const { session } = await terminalWith([t.hostRpc], "\r\n", 40);
        await feed(session, `${"y".repeat(2001)}\r\n`);
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        t.mouse(view, 2, 5, "move");
        await settle(50);
        expect(t.asked).toStrictEqual([]);
    });

    it("the terminal closed between hover and click: no error", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const errors: unknown[] = [];
        const { instance } = await terminalWith([t.hostRpc], "TICKET-1\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.hostRpc.notify("terminal.closed", { id: instance.id, reason: "process" });
        await settle(10);
        try {
            t.ctrlClick(view, 2, 0);
        } catch (e) {
            errors.push(e);
        }
        await settle(30);
        expect(errors).toStrictEqual([]);
        expect(t.activated).toStrictEqual([]);
    });

    it("Ctrl+press and release on a link without a prior move activates it", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await terminalWith([t.hostRpc], "TICKET-1\r\n");
        const view = t.widget();
        t.ctrlClick(view, 2, 0);
        await settle(80);
        expect(t.activated).toStrictEqual(["TICKET-1"]);
    });

    it("a restarted subprocess: the new provider's links show, the old ones do not", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const { instance } = await terminalWith([t.hostRpc], "TICKET-1\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.attached.dispose();
        const second = t.spawn();
        second.hostRpc.notify("terminal.opened", { id: instance.id, name: "links", launch: {} });
        const got: string[] = [];
        second.ns.registerLinkProvider({
            provideTerminalLinks: (c) => (c.line.startsWith("TICKET") ? [new TerminalLink(0, 3)] : []),
            handleTerminalLink: () => {
                got.push("new");
            },
        });
        await settle(30);
        t.mouse(view, 1, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("___");
        });
        t.ctrlClick(view, 1, 0);
        await vi.waitFor(() => {
            expect(got).toStrictEqual(["new"]);
        });
        expect(t.activated).toStrictEqual([]);
    });

    it("a hanging provider on row 0 doesn't block row 1 nor paint late", async () => {
        const t = boot();
        const hang = Promise.withResolvers<vscode.TerminalLink[]>();
        t.ns.registerLinkProvider({
            provideTerminalLinks: (c) => (c.line.startsWith("slow") ? hang.promise : [new TerminalLink(0, 4)]),
            handleTerminalLink: () => undefined,
        });
        await terminalWith([t.hostRpc], "slow TICKET\r\nfast\r\n");
        const view = t.widget();
        t.mouse(view, 1, 0, "move");
        await settle(20);
        t.mouse(view, 1, 1, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 1)).toBe("____");
        });
        hang.resolve([new TerminalLink(0, 4)]);
        await settle(50);
        expect(t.underlined(view, 0)).toBe("");
        expect(t.underlined(view, 1)).toBe("____");
    });

    it("Ctrl pressed alone under a resting pointer underlines the extension's link", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await terminalWith([t.hostRpc], "see TICKET-42 now\r\n");
        const view = t.widget();
        t.mouse(view, 6, 0, "move", { ctrlKey: false });
        await settle(20);
        h.testApp.backend.sendRaw("\x1b[57442;5u");
        h.testApp.backend.flushInput();
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("    _________");
        });
    });

    it("a terminal in an editor tab has extension links", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const session = new ExtensionPtySession({
            cols: 80,
            rows: 10,
            name: "links",
            onInput: () => undefined,
            onResize: () => undefined,
        });
        await session.xtermReady;
        const instance = h.container
            .get(TerminalEditorServiceDIToken)
            .createTerminal({ session, cwd: ws.dir }) as unknown as { id: number };
        t.hostRpc.notify("terminal.opened", { id: instance.id, name: "links", launch: {} });
        await feed(session, "TICKET-5\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.ctrlClick(view, 2, 0);
        await vi.waitFor(() => {
            expect(t.activated).toStrictEqual(["TICKET-5"]);
        });
    });

    it("two extensions with overlapping links: the first registered wins the click", async () => {
        const t = boot();
        const second = t.spawn();
        const got: string[] = [];
        t.ns.registerLinkProvider({
            provideTerminalLinks: () => [new TerminalLink(0, 8)],
            handleTerminalLink: () => {
                got.push("first");
            },
        });
        await settle(10);
        second.ns.registerLinkProvider({
            provideTerminalLinks: () => [new TerminalLink(2, 2)],
            handleTerminalLink: () => {
                got.push("second");
            },
        });
        await terminalWith([t.hostRpc, second.hostRpc], "TICKET-1\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.ctrlClick(view, 2, 0);
        await vi.waitFor(() => {
            expect(got).toStrictEqual(["first"]);
        });
    });

    it("new output scrolling the hovered line up re-checks the link under the pointer", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const { session } = await terminalWith([t.hostRpc], "TICKET-1\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        await feed(session, Array.from({ length: 12 }, (_, i) => `plain ${String(i)}`).join("\r\n") + "\r\n");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("");
        });
        t.ctrlClick(view, 2, 0);
        await settle(30);
        expect(t.activated).toStrictEqual([]);
    });

    it("Open Last Local File Link with enableFileLinks off and an extension link on screen: nothing opens", async () => {
        const t = boot({ "terminal.integrated.enableFileLinks": "off" });
        t.ns.registerLinkProvider(t.tickets);
        await terminalWith([t.hostRpc], "src/a.ts TICKET-1\r\n");
        await h.commands.execute("workbench.action.terminal.openFileLink");
        await settle(50);
        expect(h.container.get(EditorServiceDIToken).getActiveEditor()).toBeNull();
        expect(t.activated).toStrictEqual([]);
    });
});
