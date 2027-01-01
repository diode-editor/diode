import { Point } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import type { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { feed, type ITerminalWidgetDriver, terminalWidgetDriver } from "../../../TestUtils/terminalLinks.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../TestUtils/timing.ts";
import type { HostRpc, SubprocessRpc } from "../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../api/common/rpcEndpoint.ts";
import { TerminalLink } from "../api/common/terminalLinks.ts";
import { createTerminalNamespace } from "../api/common/terminalNamespace.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySession } from "../contrib/terminal/node/extensionPtySession.ts";
import { TerminalLinkProviderServiceDIToken } from "../contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { TerminalCustomer } from "../services/extensions/node/customers/terminalCustomer.ts";

const FILE_TIP = "Open file in editor (ctrl + click)";

describe("Workbench — the hover popup of a terminal link", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let session: ExtensionPtySession;
    let t: ITerminalWidgetDriver;
    let view: TerminalViewElement;

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function boot(output: string, beforeOutput?: (terminalId: number) => void): Promise<void> {
        ws = createTempWorkspace({ prefix: "diode-terminal-link-hover-", files: { "src/a.ts": "1\n2\n3\n" } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            configurationService: createTestConfigurationService({ "workbench.hover.delay": 60 }),
        });
        t = terminalWidgetDriver(h);
        session = new ExtensionPtySession({
            cols: 80,
            rows: 10,
            name: "links",
            onInput: () => undefined,
            onResize: () => undefined,
        });
        await session.xtermReady;
        const instance = h.container.get(TerminalServiceDIToken).createInstance({ session, cwd: ws.dir });
        beforeOutput?.(instance.id);
        h.commands.execute("workbench.action.terminal.toggleTerminal");
        h.testApp.render();
        await feed(session, output);
        view = t.widget();
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function waitForPopup(text: string): Promise<void> {
        await vi.waitFor(() => {
            expect(screen()).toContain(text);
        });
    }

    /** Where the text is on the screen. */
    function find(text: string): Point {
        const rows = screen().split("\n");
        const y = rows.findIndex((row) => row.includes(text));
        return new Point(rows[y].indexOf(text), y);
    }

    function screenMouse(at: Point, action: MouseToken["action"], button: MouseToken["button"] = "none"): void {
        const origin = view.globalPosition;
        t.mouse(view, at.x - origin.x, at.y - origin.y, action, { button, ctrlKey: false });
    }

    it("a resting mouse opens the popup right above the link; leaving closes it", async () => {
        await boot("\r\nsrc/a.ts:3 is here\r\n");
        t.mouse(view, 4, 1, "move");
        await vi.waitFor(() => {
            expect(t.underlined(view, 1)).toBe("__________");
        });
        expect(screen()).not.toContain(FILE_TIP);
        await waitForPopup(FILE_TIP);
        // The popup's bottom border is between its text and the link.
        expect(find(FILE_TIP).y).toBe(view.globalPosition.y + 1 - 2);
        expect(t.underlined(view, 1)).toBe("__________");

        t.mouse(view, 15, 1, "move");
        await vi.waitFor(() => {
            expect(screen()).not.toContain(FILE_TIP);
        });
        expect(t.underlined(view, 1)).toBe("");
    });

    it("a click on the label opens the file at its line, as Ctrl+click does, and closes the popup", async () => {
        await boot("\r\nsrc/a.ts:3\r\n");
        t.mouse(view, 4, 1, "move");
        await waitForPopup(FILE_TIP);
        const label = find(FILE_TIP);
        screenMouse(label, "move");
        // Longer than the grace after the mouse left the link.
        await settle(300);
        expect(screen()).toContain(FILE_TIP);
        screenMouse(label, "press", "left");
        screenMouse(label, "release", "left");
        await vi.waitFor(() => {
            expect(h.activeEditor().uri.fsPath).toBe(ws.path("src/a.ts"));
        });
        expect(h.activeEditor().primaryCursorLine).toBe(2);
        expect(screen()).not.toContain(FILE_TIP);
    });

    it("a key, output on the link's row and a scroll close the popup", async () => {
        await boot(`${"x\r\n".repeat(30)}src/a.ts `);
        const row = session.buffer!.length - 1 - session.buffer!.viewportY;
        t.mouse(view, 1, row, "move");
        await waitForPopup(FILE_TIP);
        h.testApp.sendKey("a");
        expect(screen()).not.toContain(FILE_TIP);

        t.mouse(view, 2, row, "move");
        await waitForPopup(FILE_TIP);
        await feed(session, "done");
        expect(screen()).not.toContain(FILE_TIP);

        t.mouse(view, 3, row, "move");
        await waitForPopup(FILE_TIP);
        t.mouse(view, 3, row, "scroll-up");
        await vi.waitFor(() => {
            expect(screen()).not.toContain(FILE_TIP);
        });
        expect(h.container.get(EditorServiceDIToken).getActiveEditor()).toBeNull();
    });

    it("a program with mouse tracking has no popup", async () => {
        await boot("src/a.ts\x1b[?1000h");
        t.mouse(view, 2, 0, "move");
        await settle(150);
        expect(screen()).not.toContain(FILE_TIP);
    });

    it("[api:TerminalLink.tooltip] [api:TerminalLinkProvider.handleTerminalLink] the popup shows the extension's tooltip literally; a click on it hands the extension its link, also after the mouse asked about another line", async () => {
        const handled: vscode.TerminalLink[] = [];
        const provided: vscode.TerminalLink[] = [];
        await boot("\r\nother line\r\nsee TICKET-42\r\n", (terminalId) => {
            const customer = new TerminalCustomer(
                undefined,
                undefined,
                h.container.get(TerminalLinkProviderServiceDIToken),
            );
            const [a, b] = createInProcessChannelPair();
            const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
            const ns = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
            customer.attach({ rpc: hostRpc, logger: undefined });
            hostRpc.notify("terminal.opened", { id: terminalId, name: "links", launch: {} });
            ns.registerLinkProvider({
                provideTerminalLinks: (context) => {
                    const start = context.line.indexOf("TICKET-42");
                    if (start < 0) return [];
                    const link = new TerminalLink(start, 9, "Open *ticket*");
                    provided.push(link);
                    return [link];
                },
                handleTerminalLink: (link) => {
                    handled.push(link);
                },
            });
        });
        const tip = "Open *ticket* (ctrl + click)";
        await settle(20);
        t.mouse(view, 6, 2, "move");
        await waitForPopup(tip);
        const label = find(tip);
        // On the way to the popup the mouse crosses another row: the extension is asked about it and drops the link.
        t.mouse(view, 0, 1, "move");
        await settle(20);
        screenMouse(label, "move");
        screenMouse(label, "press", "left");
        screenMouse(label, "release", "left");
        await vi.waitFor(() => {
            expect(handled).toHaveLength(1);
        });
        expect(provided).toHaveLength(2);
        expect(handled[0]).toBe(provided[1]);
    });
});
