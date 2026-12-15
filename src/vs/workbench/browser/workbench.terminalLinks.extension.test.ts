import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { feed, terminalWidgetDriver } from "../../../TestUtils/terminalLinks.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import type { HostRpc, SubprocessRpc } from "../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../api/common/rpcEndpoint.ts";
import { createTerminalNamespace } from "../api/common/terminalNamespace.ts";
import { TerminalLink } from "../api/common/vscodeTypes.ts";
import { type ITerminalInstance, TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySession } from "../contrib/terminal/node/extensionPtySession.ts";
import { TerminalLinkProviderServiceDIToken } from "../contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { TerminalCustomer } from "../services/extensions/node/customers/terminalCustomer.ts";

/**
 * The extensions' terminal links through the real bridge: an extension's provider in the subprocess's `vscode.window`,
 * the RPC, the host's provider registry and the link surface of the terminal on screen.
 */
describe("Workbench — terminal links of extensions", () => {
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
        const [a, b] = createInProcessChannelPair();
        const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
        const ns = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
        const attached = customer.attach({ rpc: hostRpc, logger: undefined });
        // What the subprocess was asked: the line of every `terminal.provideLinks`, the link ids it activated.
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
        return { hostRpc, ns, attached, asked, activated, tickets, ...terminalWidgetDriver(h) };
    }

    async function panelTerminalWith(
        hostRpc: HostRpc,
        output: string,
    ): Promise<{ session: ExtensionPtySession; instance: ITerminalInstance }> {
        const session = new ExtensionPtySession({
            cols: 80,
            rows: 10,
            name: "links",
            onInput: () => undefined,
            onResize: () => undefined,
        });
        await session.xtermReady;
        const instance = h.container.get(TerminalServiceDIToken).createInstance({ session, cwd: ws.dir });
        // The host announces every instance to the subprocess.
        hostRpc.notify("terminal.opened", { id: instance.id, name: "links", launch: {} });
        h.commands.execute("workbench.action.terminal.toggleTerminal");
        h.testApp.render();
        await feed(session, output);
        return { session, instance };
    }

    it("Ctrl+hover underlines exactly the extension's link; Ctrl+click hands it to the extension", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await panelTerminalWith(t.hostRpc, "see TICKET-42 now\r\n");
        const view = t.widget();
        t.mouse(view, 6, 0, "move", { ctrlKey: false });
        expect(t.underlined(view, 0)).toBe("");
        t.mouse(view, 6, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("    _________");
        });
        t.mouse(view, 15, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("");
        });
        // One question for the line: moves along it and the click reuse the answer.
        expect(t.asked).toStrictEqual(["see TICKET-42 now"]);
        t.ctrlClick(view, 8, 0);
        await vi.waitFor(() => {
            expect(t.activated).toStrictEqual(["TICKET-42"]);
        });
        expect(t.asked).toHaveLength(1);
    });

    it("a click without Ctrl, or a Ctrl+drag off the link, activates nothing", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await panelTerminalWith(t.hostRpc, "see TICKET-42 now\r\n");
        const view = t.widget();
        t.mouse(view, 6, 0, "press", { button: "left", ctrlKey: false });
        t.mouse(view, 6, 0, "release", { button: "left", ctrlKey: false });
        t.mouse(view, 6, 0, "press", { button: "left" });
        t.mouse(view, 15, 0, "release", { button: "left" });
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(t.activated).toStrictEqual([]);
    });

    it("changed text on the line asks again; the old link goes away", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const { session } = await panelTerminalWith(t.hostRpc, "TICKET-1\r\n");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        await feed(session, "\x1b[1;1Hnothing!");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("");
        });
        expect(t.asked).toStrictEqual(["TICKET-1", "nothing!"]);
    });

    it("the extension's link over a file path wins: underlined is the link, Ctrl+click opens no file", async () => {
        const t = boot();
        t.ns.registerLinkProvider({
            provideTerminalLinks: (context) => {
                const start = context.line.indexOf("a.ts");
                return start < 0 ? [] : [new TerminalLink(start, 4)];
            },
            handleTerminalLink: () => {
                t.activated.push("a.ts");
            },
        });
        await panelTerminalWith(t.hostRpc, "src/a.ts\r\n");
        const view = t.widget();
        t.mouse(view, 5, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("    ____");
        });
        // Off the extension's link the file link is there.
        t.mouse(view, 1, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("________");
        });
        t.ctrlClick(view, 5, 0);
        await vi.waitFor(() => {
            expect(t.activated).toStrictEqual(["a.ts"]);
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(h.container.get(EditorServiceDIToken).getActiveEditor()).toBeNull();
    });

    it('`enableFileLinks: "off"`: the extension\'s link is there, the file link is not', async () => {
        const t = boot({ "terminal.integrated.enableFileLinks": "off" });
        t.ns.registerLinkProvider(t.tickets);
        await panelTerminalWith(t.hostRpc, "src/a.ts TICKET-7\r\n");
        const view = t.widget();
        t.mouse(view, 10, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("         ________");
        });
        t.mouse(view, 2, 0, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 0)).toBe("");
        });
    });

    it("a link wrapped over two rows and after wide characters is underlined on exactly its cells", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        const { session } = await panelTerminalWith(t.hostRpc, "");
        const cols = session.buffer!.cols;
        // `中文 ` takes 5 cells; the link starts 4 cells before the row's end and wraps after `TICK`.
        const line = `中文 ${"x".repeat(cols - 9)}TICKET-42`;
        await feed(session, `${line}\r\n`);
        const view = t.widget();
        t.mouse(view, 1, 1, "move");
        await vi.waitFor(() => {
            expect([t.underlined(view, 0), t.underlined(view, 1)]).toStrictEqual([
                `${" ".repeat(cols - 4)}____`,
                "_____",
            ]);
        });
        expect(t.asked).toStrictEqual([line]);
    });

    it("a program with mouse tracking owns the mouse: no links, no questions", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await panelTerminalWith(t.hostRpc, "TICKET-1\x1b[?1000h");
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(t.underlined(view, 0)).toBe("");
        expect(t.asked).toStrictEqual([]);
    });

    it("the subprocess going away takes its links with it", async () => {
        const t = boot();
        t.ns.registerLinkProvider(t.tickets);
        await panelTerminalWith(t.hostRpc, "TICKET-1\r\n");
        t.attached.dispose();
        const view = t.widget();
        t.mouse(view, 2, 0, "move");
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(t.underlined(view, 0)).toBe("");
        expect(t.asked).toStrictEqual([]);
    });
});
