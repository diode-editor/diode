import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { HostRpc, SubprocessRpc } from "../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../api/common/rpcEndpoint.ts";
import { createTerminalNamespace, type ITerminalNamespace } from "../api/common/terminalNamespace.ts";
import { TerminalExitReason } from "../api/common/vscodeTypes.ts";
import { ExtensionTerminalAdapter } from "../contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TerminalEditorServiceDIToken } from "../contrib/terminal/browser/terminalEditorService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import {
    ExtensionPtySessionFactoryDIToken,
    TerminalSessionFactoryDIToken,
} from "../contrib/terminal/common/terminalSessionFactory.ts";
import { EmbeddedTerminalSession } from "../contrib/terminal/node/embeddedTerminalSession.ts";
import { TerminalCustomer } from "../services/extensions/node/customers/terminalCustomer.ts";

import { ViewsServiceDIToken } from "./parts/views/viewsService.ts";

/** From `createTerminal` over the wire to the real node-pty and back: `exitStatus` and the frame. */
describe("Workbench — an extension's terminal that fails to launch", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let ns: ITerminalNamespace;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-terminal-launch-", files: {} });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            containerOverrides: (container) => {
                container.bind(
                    TerminalSessionFactoryDIToken,
                    () => (options) => new EmbeddedTerminalSession({ ...options, shell: "/bin/sh" }),
                );
            },
        });
        const terminals = h.container.get(TerminalServiceDIToken);
        const adapter = new ExtensionTerminalAdapter(
            terminals,
            h.container.get(ViewsServiceDIToken),
            h.container.get(ExtensionPtySessionFactoryDIToken),
            h.container.get(TerminalEditorServiceDIToken),
            h.container.get(IConfigurationServiceDIToken),
        );
        const [host, subprocess] = createInProcessChannelPair();
        ns = createTerminalNamespace(new RpcEndpoint(subprocess) as unknown as SubprocessRpc);
        const customer = new TerminalCustomer(adapter);
        customer.attach({ rpc: new RpcEndpoint(host) as unknown as HostRpc, logger: undefined });
        customer.pushInitialState();
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it.each([1, 2])(
        "[api:TerminalOptions.shellArgs] a string: opened, closed without a code, upstream's text on the screen; location %i",
        async (location) => {
            const events: string[] = [];
            ns.onDidOpenTerminal((t) => events.push(`open ${t.name}`));
            ns.onDidCloseTerminal((t) => events.push(`close ${t.name}`));
            const terminal = ns.createTerminal({ name: "Split", shellArgs: "-c 'echo a b'", location });
            terminal.show();

            await vi.waitFor(() => {
                expect(terminal.exitStatus).toStrictEqual({ code: undefined, reason: TerminalExitReason.Process });
            });
            expect(events).toStrictEqual(["open Split", "close Split"]);
            await expect(terminal.processId).resolves.toBeUndefined();
            expect(ns.terminals).toStrictEqual([]);

            h.testApp.render();
            const words = h.testApp.backend
                .screenToString()
                .replace(/[^\w.():]+/gu, " ")
                .trim();
            expect(words).toContain(
                "The terminal process failed to launch: A native exception occurred during launch (args as a string is not supported on unix.).",
            );
            expect(words).toContain("Open Help");
        },
    );
});
