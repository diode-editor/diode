import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { FakeEditorTerminals } from "../../../../../../TestUtils/FakeEditorTerminals.ts";
import { FakeExtensionPtySession } from "../../../../../../TestUtils/FakeExtensionPtySession.ts";
import { FakeTerminalSurface } from "../../../../../../TestUtils/FakeTerminalSurface.ts";
import { createTestConfigurationService } from "../../../../../../TestUtils/testConfigurationService.ts";
import type { HostRpc, SubprocessRpc } from "../../../../api/common/extHostProtocol.ts";
import type { IExtensionTerminalEvents, IExtensionTerminalSink } from "../../../../api/common/iExtensionWindowSinks.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import { createTerminalNamespace } from "../../../../api/common/terminalNamespace.ts";
import { EventEmitter, TerminalExitReason, TerminalLocation, ViewColumn } from "../../../../api/common/vscodeTypes.ts";
import { makeViewsHarness } from "../../../../browser/parts/views/viewsService.testUtils.ts";
import { ExtensionTerminalAdapter } from "../../../../contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TERMINAL_VIEW_ID, TerminalService } from "../../../../contrib/terminal/browser/terminalService.ts";

import { TerminalCustomer } from "./terminalCustomer.ts";

/** The in-process pair sends via a microtask. */
async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await new Promise<void>((r) => setTimeout(r, 0));
}

function setup(options: { pushInitialState?: boolean } = {}) {
    const views = makeViewsHarness();
    const sessions: FakeTerminalSurface[] = [];
    let nextPid = 500;
    const service = new TerminalService(views.service, createTestConfigurationService({}), (o) => {
        const surface = new FakeTerminalSurface(o.shell ?? "/bin/bash", nextPid++);
        sessions.push(surface);
        return surface;
    });
    views.service.attachRegisteredContainers();
    const ptySessions: FakeExtensionPtySession[] = [];
    const editorTerminals = new FakeEditorTerminals(service);
    const adapter = new ExtensionTerminalAdapter(
        service,
        views.service,
        (o) => {
            const session = new FakeExtensionPtySession(o);
            ptySessions.push(session);
            return session;
        },
        editorTerminals,
        createTestConfigurationService({}),
    );
    const customer = new TerminalCustomer(adapter);
    const [a, b] = createInProcessChannelPair();
    const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
    const subRpc = new RpcEndpoint(b) as unknown as SubprocessRpc;
    const ns = createTerminalNamespace(subRpc);
    const attached = customer.attach({ rpc: hostRpc, logger: undefined });
    if (options.pushInitialState !== false) customer.pushInitialState();
    return { views, service, sessions, ptySessions, customer, ns, attached, hostRpc, subRpc, editorTerminals };
}

describe("extension terminals — over the wire", () => {
    it("createTerminal → a shell in the integrated terminal; onDidOpenTerminal with the same object, pid, active", async () => {
        const h = setup();
        const onOpen = vi.fn();
        h.ns.onDidOpenTerminal(onOpen);
        const terminal = h.ns.createTerminal({ name: "Bazel Java: cleanup", shellPath: "/bin/sh", cwd: "/tmp" });
        await flush();

        const [instance] = h.service.getInstances();
        expect(instance.title).toBe("Bazel Java: cleanup");
        expect(instance.launch.shellPath).toBe("/bin/sh");
        expect(instance.launch.cwd).toBe("/tmp");
        expect(onOpen).toHaveBeenCalledWith(terminal);
        await expect(terminal.processId).resolves.toBe(500);
        expect(h.ns.activeTerminal).toBe(terminal);
        h.service.dispose();
    });

    it("sendText right after createTerminal (before opened) reaches the shell with Enter", async () => {
        // This is how the fork's cleanup writes: createTerminal + a series of sendText in one tick.
        const h = setup();
        const terminal = h.ns.createTerminal("cleanup");
        terminal.sendText('echo "==> step"');
        terminal.sendText("rm -rf '/tmp/x' && echo removed");
        await flush();
        expect(h.sessions[0].writes).toStrictEqual(['echo "==> step"\r', "rm -rf '/tmp/x' && echo removed\r"]);
        h.service.dispose();
    });

    it("show opens the panel on the TERMINAL tab and focuses it; hide hides only the shown one", async () => {
        const h = setup();
        const focus = vi.fn();
        h.service.onDidRequestFocus(focus);
        const first = h.ns.createTerminal("first");
        const second = h.ns.createTerminal("second");
        await flush();
        first.show();
        await flush();
        expect(h.views.panelService.visible).toBe(true);
        expect(h.views.panelService.getActiveViewId()).toBe(TERMINAL_VIEW_ID);
        expect(h.service.getActiveInstance()?.title).toBe("first");
        expect(h.ns.activeTerminal).toBe(first);
        expect(focus).toHaveBeenCalledTimes(1);

        second.hide(); // not the one shown — the panel stays
        await flush();
        expect(h.views.panelService.visible).toBe(true);
        first.hide();
        await flush();
        expect(h.views.panelService.visible).toBe(false);

        second.show(true);
        await flush();
        expect(h.views.panelService.visible).toBe(true);
        expect(h.ns.activeTerminal).toBe(second);
        expect(focus).toHaveBeenCalledTimes(1);
        h.service.dispose();
    });

    it("hide leaves the panel alone when another panel tab is active", async () => {
        const h = setup();
        h.views.panelService.addView({ id: "output", title: "OUTPUT", content: null });
        const terminal = h.ns.createTerminal("t");
        await flush();
        h.views.panelService.setActiveView("output");
        h.views.panelService.setVisible(true);
        terminal.hide();
        await flush();
        expect(h.views.panelService.visible).toBe(true);
        h.service.dispose();
    });

    it("extension dispose → instance closed, exitStatus Extension; shell exit → Process with the code", async () => {
        const h = setup();
        const onClose = vi.fn();
        h.ns.onDidCloseTerminal(onClose);
        const disposed = h.ns.createTerminal("a");
        const exited = h.ns.createTerminal("b");
        await flush();
        disposed.dispose();
        await flush();
        h.sessions[1].emitExit(3);
        await flush();
        expect(h.service.getInstances()).toStrictEqual([]);
        expect(h.sessions[0].disposed).toBe(true);
        expect(disposed.exitStatus).toStrictEqual({ code: undefined, reason: TerminalExitReason.Extension });
        expect(exited.exitStatus).toStrictEqual({ code: 3, reason: TerminalExitReason.Process });
        expect(onClose.mock.calls.map(([t]) => (t as vscode.Terminal).name)).toStrictEqual(["a", "b"]);
        expect(h.ns.terminals).toStrictEqual([]);
        h.service.dispose();
    });

    it("Kill by the user → exitStatus User", async () => {
        const h = setup();
        const terminal = h.ns.createTerminal("t");
        await flush();
        h.service.closeInstance(h.service.getActiveInstance()?.id);
        await flush();
        expect(terminal.exitStatus?.reason).toBe(TerminalExitReason.User);
        h.service.dispose();
    });

    it("the user's shell is visible in terminals; the extension's sendText reaches it", async () => {
        const h = setup();
        h.service.newTerminal();
        await flush();
        expect(h.ns.terminals.map((t) => t.name)).toStrictEqual(["bash"]);
        const [human] = h.ns.terminals;
        expect(h.ns.activeTerminal).toBe(human);
        expect((human.creationOptions as vscode.TerminalOptions).shellPath).toBe("/bin/bash");
        human.sendText("pwd");
        await flush();
        expect(h.sessions[0].writes).toStrictEqual(["pwd\r"]);
        h.service.dispose();
    });

    it("hideFromUser: present in terminals, absent from tabs; show brings it to tabs and makes it active", async () => {
        const h = setup();
        h.service.newTerminal();
        const hidden = h.ns.createTerminal({ name: "bg", hideFromUser: true });
        await flush();
        expect(h.ns.terminals).toContain(hidden);
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["bash"]);
        expect(h.ns.activeTerminal?.name).toBe("bash");
        hidden.show();
        await flush();
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["bash", "bg"]);
        expect(h.ns.activeTerminal).toBe(hidden);
        h.service.dispose();
    });

    it("new subprocess snapshot: instances in creation order (including hidden ones) and the active one", async () => {
        const h = setup({ pushInitialState: false });
        h.service.newTerminal();
        h.service.createInstance({ name: "bg", hideFromUser: true });
        h.service.newTerminal();
        h.service.setActiveInstance(1);
        // No events go out before the seed: the subprocess has no handlers yet.
        await flush();
        expect(h.ns.terminals).toStrictEqual([]);

        h.customer.pushInitialState();
        await flush();
        expect(h.ns.terminals.map((t) => t.name)).toStrictEqual(["bash", "bg", "bash"]);
        expect((h.ns.terminals[1].creationOptions as vscode.TerminalOptions).hideFromUser).toBe(true);
        expect(h.ns.activeTerminal).toBe(h.ns.terminals[0]);
        h.service.dispose();
    });

    it("[api:Terminal.state] typing and sendText → isInteractedWith: one state event per terminal, one message", async () => {
        const h = setup();
        const changes: string[] = [];
        h.ns.onDidChangeTerminalState((t) => changes.push(`${t.name} ${String(t.state.isInteractedWith)}`));
        const sent: string[] = [];
        const notify = h.hostRpc.notify.bind(h.hostRpc);
        vi.spyOn(h.hostRpc, "notify").mockImplementation((method, params) => {
            sent.push(method);
            notify(method as never, params as never);
        });
        const own = h.ns.createTerminal({ name: "own", shellPath: "/opt/unknown-shell" });
        await flush();
        h.service.createInstance({ name: "user", shellPath: "/opt/unknown-shell" });
        await flush();
        expect(own.state.isInteractedWith).toBe(false);
        own.sendText("ls");
        own.sendText("pwd");
        await flush();
        h.sessions[1].write("k");
        h.sessions[1].write("l");
        await flush();
        expect(changes).toStrictEqual(["own true", "user true"]);
        expect(own.state).toStrictEqual({ isInteractedWith: true, shell: undefined });
        expect(sent.filter((m) => m === "terminal.interaction")).toHaveLength(2);
        h.service.dispose();
    });

    it("[api:Terminal.state] the shell type: own terminal fires after onDidOpenTerminal, snapshot terminals have it too", async () => {
        const h = setup({ pushInitialState: false });
        h.service.createInstance({ shellPath: "/usr/bin/fish" });
        h.customer.pushInitialState();
        await flush();
        const order: string[] = [];
        h.ns.onDidOpenTerminal((t) => order.push(`open ${t.name} ${String(t.state.shell)}`));
        h.ns.onDidChangeTerminalState((t) => order.push(`state ${t.name} ${String(t.state.shell)}`));
        const own = h.ns.createTerminal({ name: "z", shellPath: "/bin/zsh" });
        expect(own.state.shell).toBeUndefined();
        await flush();
        expect(h.ns.terminals.map((t) => [t.name, t.state.shell])).toStrictEqual([
            ["fish", "fish"],
            ["z", "zsh"],
        ]);
        expect(order).toStrictEqual(["open z undefined", "state z zsh"]);
        h.service.dispose();
    });

    it("interaction before the seed (or a previous subprocess) arrives with the snapshot", async () => {
        const h = setup({ pushInitialState: false });
        h.service.newTerminal();
        h.service.newTerminal();
        h.sessions[0].write("early");
        h.customer.pushInitialState();
        await flush();
        expect(h.ns.terminals.map((t) => t.state.isInteractedWith)).toStrictEqual([true, false]);
        h.service.dispose();
    });

    it("before the seed no opened, closed, activeChanged, interaction or titleChanged is sent", async () => {
        const h = setup({ pushInitialState: false });
        const sent: string[] = [];
        vi.spyOn(h.hostRpc, "notify").mockImplementation((method) => {
            sent.push(method);
        });
        h.service.newTerminal();
        h.sessions[0].write("k");
        h.service.renameInstance(h.service.getActiveInstance()?.id, "renamed");
        h.service.closeInstance(h.service.getActiveInstance()?.id);
        expect(sent).toStrictEqual([]);
        h.customer.pushInitialState();
        expect(sent).toStrictEqual(["terminal.activeChanged"]);
        h.service.dispose();
    });

    it("shell integration events wait for the seed: the snapshot carries what came before", () => {
        let events: IExtensionTerminalEvents | undefined;
        const sink = {
            snapshot: () => ({ terminals: [], activeId: null, shellIntegrations: [] }),
            subscribe: (subscriber: IExtensionTerminalEvents) => {
                events = subscriber;
                return { dispose: () => undefined };
            },
        } as unknown as IExtensionTerminalSink;
        const customer = new TerminalCustomer(sink);
        const [a] = createInProcessChannelPair();
        const rpc = new RpcEndpoint(a) as unknown as HostRpc;
        const sent: string[] = [];
        vi.spyOn(rpc, "notify").mockImplementation((method) => {
            sent.push(method);
        });
        customer.attach({ rpc, logger: undefined });
        events?.shellExecutionData({ id: 1, data: "x" });
        expect(sent).toStrictEqual([]);
        customer.pushInitialState();
        events?.shellExecutionData({ id: 1, data: "x" });
        expect(sent).toStrictEqual(["terminal.activeChanged", "terminal.shellExecution.data"]);
    });

    it("after spawn cleanup there is no seed — the dead spawn's RPC is not touched", () => {
        const h = setup({ pushInitialState: false });
        const sent: string[] = [];
        vi.spyOn(h.hostRpc, "notify").mockImplementation((method) => {
            sent.push(method);
        });
        h.attached.dispose();
        h.customer.pushInitialState();
        expect(sent).toStrictEqual([]);
        h.service.dispose();
    });

    it("late cleanup of the previous spawn does not touch the new one", async () => {
        const h = setup();
        const [a, b] = createInProcessChannelPair();
        const ns2 = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
        h.customer.attach({ rpc: new RpcEndpoint(a) as unknown as HostRpc, logger: undefined });
        h.attached.dispose();
        // The seed goes to the new spawn — cleanup of the old one didn't reset it.
        h.customer.pushInitialState();
        h.service.newTerminal();
        await flush();
        expect(ns2.terminals.map((t) => t.name)).toStrictEqual(["bash"]);
        h.service.dispose();
    });

    it("subprocess death: extension shells survive, labels are forgotten; no more events are sent", async () => {
        const h = setup();
        const terminal = h.ns.createTerminal("t");
        await flush();
        const sentBefore: string[] = [];
        const spy = vi.spyOn(h.hostRpc, "notify").mockImplementation((method) => {
            sentBefore.push(method);
        });
        h.attached.dispose();
        h.service.newTerminal();
        expect(sentBefore).toStrictEqual([]);
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["t", "bash"]);
        spy.mockRestore();

        const [a, b] = createInProcessChannelPair();
        const ns2 = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
        h.customer.attach({ rpc: new RpcEndpoint(a) as unknown as HostRpc, logger: undefined });
        h.customer.pushInitialState();
        await flush();
        expect(ns2.terminals.map((t) => t.name)).toStrictEqual(["t", "bash"]);
        expect(ns2.terminals[0]).not.toBe(terminal);
        h.service.dispose();
    });

    it("without a sink: notifications are accepted silently, no snapshot", async () => {
        const customer = new TerminalCustomer(undefined);
        const [a, b] = createInProcessChannelPair();
        const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
        const ns = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
        const attached = customer.attach({ rpc: hostRpc, logger: undefined });
        customer.pushInitialState();
        const terminal = ns.createTerminal("void");
        terminal.sendText("x");
        await flush();
        expect(ns.terminals).toStrictEqual([terminal]);
        attached.dispose();
    });

    it("location goes to the host: a column — as a tab, Panel — into the view, a parent — where the parent is", async () => {
        const h = setup();
        const beside = h.ns.createTerminal({
            name: "Claude Code",
            location: { viewColumn: ViewColumn.Beside, preserveFocus: true },
        });
        h.ns.createTerminal({ name: "panel", location: TerminalLocation.Panel });
        h.ns.createTerminal({ name: "editor", location: TerminalLocation.Editor });
        // The parent is an extension object, still before `opened`: addressed by a label.
        h.ns.createTerminal({ name: "child", location: { parentTerminal: beside } });
        await flush();

        const [besideId, editorId, childId] = h.service.getEditorInstances().map((i) => i.id);
        expect(h.editorTerminals.created).toStrictEqual([
            { id: besideId, location: { viewColumn: -2, preserveFocus: true } },
            { id: editorId, location: {} },
            { id: childId, location: { split: besideId } },
        ]);
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["panel"]);
        expect(h.ns.terminals.map((t) => t.name)).toStrictEqual(["Claude Code", "panel", "editor", "child"]);

        beside.show(true);
        await flush();
        expect(h.editorTerminals.revealed).toStrictEqual([{ id: besideId, preserveFocus: true }]);
        expect(h.views.panelService.visible).toBe(false);
        h.service.dispose();
    });

    it("parent released — location is dropped, the terminal opens in the default place", async () => {
        const h = setup();
        const parent = h.ns.createTerminal({ name: "p", location: TerminalLocation.Editor });
        parent.dispose();
        h.ns.createTerminal({ name: "orphan", location: { parentTerminal: parent } });
        await flush();
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["orphan"]);
        h.service.dispose();
    });

    it("pty terminal with location — also as a tab", async () => {
        const h = setup();
        const { pty } = makePty();
        h.ns.createTerminal({ name: "pty", pty, location: { viewColumn: ViewColumn.One } });
        await flush();
        expect(h.editorTerminals.created).toStrictEqual([
            { id: h.service.getEditorInstances()[0].id, location: { viewColumn: 1, preserveFocus: false } },
        ]);
        h.service.dispose();
    });

    it("broken subprocess envelopes do not reach the sink", async () => {
        const calls: string[] = [];
        const sink: IExtensionTerminalSink = {
            snapshot: () => ({ terminals: [], activeId: null, shellIntegrations: [] }),
            subscribe: () => ({ dispose: () => undefined }),
            create: () => calls.push("create"),
            show: () => calls.push("show"),
            hide: () => calls.push("hide"),
            sendText: () => calls.push("sendText"),
            dispose: () => calls.push("dispose"),
            ptyData: () => calls.push("ptyData"),
            ptyExit: () => calls.push("ptyExit"),
            ptyName: () => calls.push("ptyName"),
            ptyOverrideDimensions: (_, cols, rows) =>
                calls.push(`ptyOverrideDimensions ${String(cols)}x${String(rows)}`),
            executeCommand: () => calls.push("executeCommand"),
            reset: () => calls.push("reset"),
        };
        const customer = new TerminalCustomer(sink);
        const [a, b] = createInProcessChannelPair();
        // A handler that throws on a broken envelope is swallowed by RPC with a warning —
        // zero warnings means parsing cut the envelope off before the sink.
        const warnings: string[] = [];
        const logger = {
            trace: () => undefined,
            debug: () => undefined,
            info: () => undefined,
            warn: (message: string) => warnings.push(message),
            error: () => undefined,
            isEnabled: () => true,
        };
        const attached = customer.attach({ rpc: new RpcEndpoint(a, logger) as unknown as HostRpc, logger: undefined });
        const peer = new RpcEndpoint(b) as unknown as SubprocessRpc;
        const send = peer.notify.bind(peer) as (method: string, params: unknown) => void;
        send("terminal.create", { name: "no id" });
        send("terminal.show", { terminal: {} });
        send("terminal.hide", null);
        send("terminal.sendText", { terminal: { id: 1 } });
        send("terminal.dispose", { terminal: "x" });
        send("terminal.pty.data", { terminal: { id: 1 }, data: 5 });
        send("terminal.pty.exit", { terminal: {} });
        send("terminal.pty.name", { terminal: { id: 1 }, name: 5 });
        send("terminal.pty.name", { name: "x" });
        send("terminal.pty.overrideDimensions", { cols: 40, rows: 10 });
        send("terminal.shellIntegration.executeCommand", { id: 1 });
        await flush();
        expect(calls).toStrictEqual([]);
        expect(warnings).toStrictEqual([]);
        send("terminal.create", { extHostId: 1 });
        send("terminal.show", { terminal: { id: 1 } });
        send("terminal.hide", { terminal: { extHostId: 1 } });
        send("terminal.sendText", { terminal: { id: 1 }, text: "t" });
        send("terminal.dispose", { terminal: { id: 1 } });
        send("terminal.pty.data", { terminal: { id: 1 }, data: "x" });
        send("terminal.pty.exit", { terminal: { id: 1 } });
        send("terminal.pty.name", { terminal: { id: 1 }, name: "x" });
        send("terminal.pty.overrideDimensions", { terminal: { id: 1 }, cols: 40, rows: 10 });
        send("terminal.shellIntegration.executeCommand", { id: 1, commandLine: "ls" });
        await flush();
        expect(calls).toStrictEqual([
            "create",
            "show",
            "hide",
            "sendText",
            "dispose",
            "ptyData",
            "ptyExit",
            "ptyName",
            "ptyOverrideDimensions 40x10",
            "executeCommand",
        ]);
        attached.dispose();
        expect(calls.at(-1)).toBe("reset");
    });
});

/** In the spirit of the fork's `BazelTerminal`. */
function makePty() {
    const write = new EventEmitter<string>();
    const close = new EventEmitter<number | undefined>();
    const log: string[] = [];
    const pty: vscode.Pseudoterminal = {
        onDidWrite: write.event,
        onDidClose: close.event,
        open: (dims) => log.push(`open ${dims === undefined ? "-" : `${String(dims.columns)}x${String(dims.rows)}`}`),
        close: () => log.push("close"),
        handleInput: (data) => {
            log.push(`input ${JSON.stringify(data)}`);
            write.fire(data.replace(/(\r|\n)+/gu, "\r\n"));
        },
        setDimensions: (dims) => log.push(`dims ${String(dims.columns)}x${String(dims.rows)}`),
    };
    return { pty, write, close, log };
}

describe("extension pty — over the wire", () => {
    it("createTerminal({ pty }): emulator without a process, open with dimensions, onDidOpenTerminal, no pid", async () => {
        const h = setup();
        const p = makePty();
        const onOpen = vi.fn();
        h.ns.onDidOpenTerminal(onOpen);
        const terminal = h.ns.createTerminal({ name: "Bazel Build Status", pty: p.pty });
        await flush();
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["Bazel Build Status"]);
        expect(h.ptySessions).toHaveLength(1);
        expect(h.sessions).toStrictEqual([]);
        expect(p.log).toStrictEqual(["open 80x24", "dims 80x24"]);
        expect(onOpen).toHaveBeenCalledWith(terminal);
        await expect(terminal.processId).resolves.toBeUndefined();
        expect(h.ns.terminals.find((t) => t.name === "Bazel Build Status")).toBe(terminal);
        h.service.dispose();
    });

    it("sendText right after creation reaches handleInput AFTER open, the echo goes to the emulator in one chunk", async () => {
        // Exactly what the BJLS log does: getBazelTerminal() and sendText right away.
        const h = setup();
        const p = makePty();
        const terminal = h.ns.createTerminal({ name: "Bazel Build Status", pty: p.pty });
        terminal.sendText("\u001b[32mline one\u001b[0m");
        terminal.sendText("line two");
        await flush();
        expect(p.log).toStrictEqual([
            "open 80x24",
            "dims 80x24",
            `input ${JSON.stringify("\u001b[32mline one\u001b[0m\r")}`,
            `input ${JSON.stringify("line two\r")}`,
        ]);
        await new Promise((r) => setTimeout(r, 20));
        await flush();
        expect(h.ptySessions[0].fed).toStrictEqual(["\u001b[32mline one\u001b[0m\r\nline two\r\n"]);
        h.service.dispose();
    });

    it("user typing in the widget and widget resize reach the pty", async () => {
        const h = setup();
        const p = makePty();
        h.ns.createTerminal({ name: "t", pty: p.pty });
        await flush();
        h.ptySessions[0].write("q");
        h.ptySessions[0].resize(100, 30);
        await flush();
        expect(p.log.slice(2)).toStrictEqual([`input ${JSON.stringify("q")}`, "dims 100x30"]);
        h.service.dispose();
    });

    it("pty onDidClose: trailing output, then close with the code; without a code — code undefined", async () => {
        const h = setup();
        const a = makePty();
        const b = makePty();
        const withCode = h.ns.createTerminal({ name: "a", pty: a.pty });
        const noCode = h.ns.createTerminal({ name: "b", pty: b.pty });
        await flush();
        a.write.fire("bye");
        a.close.fire(2);
        b.close.fire(undefined);
        await flush();
        expect(h.ptySessions[0].fed).toStrictEqual(["bye"]);
        expect(withCode.exitStatus).toStrictEqual({ code: 2, reason: TerminalExitReason.Process });
        expect(noCode.exitStatus).toStrictEqual({ code: undefined, reason: TerminalExitReason.Process });
        expect(h.service.getInstances()).toStrictEqual([]);
        // Closing the instance closes the pty too — like upstream `shutdown`.
        expect(a.log.at(-1)).toBe("close");
        h.service.dispose();
    });

    it("extension dispose() and user Kill close the pty; late output is not sent", async () => {
        const h = setup();
        const a = makePty();
        const b = makePty();
        const disposed = h.ns.createTerminal({ name: "a", pty: a.pty });
        h.ns.createTerminal({ name: "b", pty: b.pty });
        await flush();
        a.write.fire("late");
        disposed.dispose();
        await flush();
        expect(a.log.at(-1)).toBe("close");
        expect(disposed.exitStatus?.reason).toBe(TerminalExitReason.Extension);
        await new Promise((r) => setTimeout(r, 20));
        expect(h.ptySessions[0].fed).toStrictEqual([]);

        h.service.closeInstance(h.service.getInstances()[0].id);
        await flush();
        expect(b.log.at(-1)).toBe("close");
        h.service.dispose();
    });

    it("extension close() throws — the terminal is closed anyway and the event is sent", async () => {
        const h = setup();
        const p = makePty();
        p.pty.close = () => {
            throw new Error("boom");
        };
        const onClose = vi.fn();
        h.ns.onDidCloseTerminal(onClose);
        const terminal = h.ns.createTerminal({ name: "t", pty: p.pty });
        await flush();
        terminal.dispose();
        await flush();
        expect(onClose).toHaveBeenCalledWith(terminal);
        h.service.dispose();
    });

    it("pty without onDidClose/handleInput/setDimensions: open without dimensions echo, input and resize are silent", async () => {
        const h = setup();
        const write = new EventEmitter<string>();
        const opened: unknown[] = [];
        const pty: vscode.Pseudoterminal = {
            onDidWrite: write.event,
            open: (dims) => opened.push(dims),
            close: () => undefined,
        };
        h.ns.createTerminal({ name: "min", pty });
        await flush();
        expect(opened).toStrictEqual([{ columns: 80, rows: 24 }]);
        h.ptySessions[0].write("x");
        h.ptySessions[0].resize(90, 20);
        await flush();
        write.fire("ok");
        await new Promise((r) => setTimeout(r, 20));
        await flush();
        expect(h.ptySessions[0].fed).toStrictEqual(["ok"]);
        h.service.dispose();
    });

    it("[api:Pseudoterminal.onDidChangeName] the name fired in open() renames the tab and reaches the extension before close", async () => {
        const h = setup();
        const name = new EventEmitter<string>();
        const close = new EventEmitter<number | undefined>();
        const pty: vscode.Pseudoterminal = {
            onDidWrite: new EventEmitter<string>().event,
            onDidChangeName: name.event,
            onDidClose: close.event,
            open: () => {
                name.fire("bar");
                close.fire(undefined);
            },
            close: () => undefined,
        };
        const titles: string[] = [];
        h.service.onDidChangeInstanceTitle((i) => titles.push(i.title));
        const seen: string[] = [];
        h.ns.onDidCloseTerminal((t) => seen.push(t.name));
        const terminal = h.ns.createTerminal({ name: "foo", pty });
        await flush();
        expect(titles).toStrictEqual(["bar"]);
        expect(seen).toStrictEqual(["bar"]);
        expect(terminal.name).toBe("bar");
        h.service.dispose();
    });

    it("[api:Terminal.name] follows the foreground process of a terminal created without a name, not of a named one", async () => {
        const h = setup();
        const unnamed = h.ns.createTerminal();
        const named = h.ns.createTerminal({ name: "Build" });
        await flush();
        expect(unnamed.name).toBe("bash");
        for (const session of h.sessions) session.emitProcessTitle("/usr/bin/top");
        await flush();
        expect([unnamed.name, named.name]).toStrictEqual(["top", "Build"]);
        h.service.dispose();
    });

    it("subprocess death closes its pty terminals, shells survive", async () => {
        const h = setup();
        h.ns.createTerminal({ name: "log", pty: makePty().pty });
        h.ns.createTerminal("shell");
        await flush();
        const sent: string[] = [];
        vi.spyOn(h.hostRpc, "notify").mockImplementation((method) => {
            sent.push(method);
        });
        h.attached.dispose();
        // Closing the pty of a dead subprocess isn't reported back to it.
        expect(sent).toStrictEqual([]);
        expect(h.service.getInstances().map((i) => i.title)).toStrictEqual(["shell"]);
        expect(h.ptySessions[0].disposed).toBe(true);
        h.service.dispose();
    });
});
