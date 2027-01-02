import { describe, expect, it, vi } from "vitest";

import { flushMicrotasks } from "../../../../../../TestUtils/timing.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";

import { type IWindowSinks, WindowCustomer } from "./windowCustomer.ts";

const NO_SINKS: IWindowSinks = {
    progressSink: undefined,
    outputSink: undefined,
    statusBarItemSink: undefined,
    quickInputSink: undefined,
    notificationSink: undefined,
};

function makeSinks() {
    return {
        progressSink: { start: vi.fn(), report: vi.fn(), end: vi.fn() },
        outputSink: {
            registerLog: vi.fn(),
            append: vi.fn(),
            write: vi.fn(),
            show: vi.fn(),
            clear: vi.fn(),
            hide: vi.fn(),
        },
        statusBarItemSink: { update: vi.fn(), remove: vi.fn(), clear: vi.fn() },
        quickInputSink: undefined,
        notificationSink: undefined,
    };
}

/** `rpcLogger.warn` catches notification handler exceptions: RpcEndpoint swallows them and logs here. */
function attach(sinks: IWindowSinks) {
    const [a, b] = createInProcessChannelPair();
    const rpcLogger = {
        trace: vi.fn(),
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        isEnabled: () => true,
    };
    const hostRpc: HostRpc = new RpcEndpoint(a, rpcLogger);
    const peer = new RpcEndpoint(b);
    const attached = new WindowCustomer(sinks).attach({ rpc: hostRpc, logger: undefined });
    return { peer, attached, rpcLogger };
}

const WINDOW_NOTIFICATIONS: readonly [string, unknown][] = [
    ["window.progress.start", { handle: 1, title: "Indexing" }],
    ["window.progress.report", { handle: 1, message: "half", increment: 50 }],
    ["window.progress.end", { handle: 1 }],
    ["output.registerLog", { channel: "ext.log", label: "Ext", extensionId: "test.ext" }],
    ["output.append", { channel: "ext.log", label: "Ext", level: "info", value: "line" }],
    ["output.show", { channel: "ext.log", label: "Ext" }],
    ["output.write", { channel: "ext.build", label: "Build", languageId: "Log", value: "Compiling" }],
    ["output.show", { channel: "ext.build", label: "Build", languageId: "Log" }],
    ["output.clear", { channel: "ext.log" }],
    ["output.hide", { channel: "ext.log" }],
    ["window.statusBarItem.update", { handle: 2, id: "ext.item", text: "ok", alignment: "left", priority: 0 }],
    ["window.statusBarItem.dispose", { handle: 2 }],
];

describe("WindowCustomer — window sinks", () => {
    it("valid notifications reach their sinks", async () => {
        const sinks = makeSinks();
        const { peer, rpcLogger } = attach(sinks);

        for (const [method, params] of WINDOW_NOTIFICATIONS) peer.notify(method, params);
        await flushMicrotasks();

        expect(sinks.progressSink.start).toHaveBeenCalledWith(
            1,
            { title: "Indexing", location: "window", cancellable: false },
            expect.any(Function),
        );
        expect(sinks.progressSink.report).toHaveBeenCalledWith(1, "half", 50);
        expect(sinks.progressSink.end).toHaveBeenCalledWith(1);
        expect(sinks.outputSink.registerLog).toHaveBeenCalledWith("ext.log", "Ext", "test.ext");
        expect(sinks.outputSink.append).toHaveBeenCalledWith("ext.log", "Ext", "info", "line");
        expect(sinks.outputSink.show).toHaveBeenCalledWith("ext.log", "Ext", undefined);
        expect(sinks.outputSink.write).toHaveBeenCalledWith("ext.build", "Build", "Log", "Compiling");
        expect(sinks.outputSink.show).toHaveBeenCalledWith("ext.build", "Build", "Log");
        expect(sinks.outputSink.clear).toHaveBeenCalledWith("ext.log");
        expect(sinks.outputSink.hide).toHaveBeenCalledWith("ext.log");
        expect(sinks.statusBarItemSink.update).toHaveBeenCalledWith(expect.objectContaining({ handle: 2, text: "ok" }));
        expect(sinks.statusBarItemSink.remove).toHaveBeenCalledWith(2);
        expect(rpcLogger.warn).not.toHaveBeenCalled();
    });

    it("junk params are dropped: the sink is not called, the handler does not throw", async () => {
        const sinks = makeSinks();
        const { peer, rpcLogger } = attach(sinks);

        for (const [method] of WINDOW_NOTIFICATIONS) peer.notify(method, "junk");
        await flushMicrotasks();

        expect(sinks.progressSink.start).not.toHaveBeenCalled();
        expect(sinks.progressSink.report).not.toHaveBeenCalled();
        expect(sinks.progressSink.end).not.toHaveBeenCalled();
        expect(sinks.outputSink.registerLog).not.toHaveBeenCalled();
        expect(sinks.outputSink.append).not.toHaveBeenCalled();
        expect(sinks.outputSink.show).not.toHaveBeenCalled();
        expect(sinks.outputSink.write).not.toHaveBeenCalled();
        expect(sinks.outputSink.clear).not.toHaveBeenCalled();
        expect(sinks.outputSink.hide).not.toHaveBeenCalled();
        expect(sinks.statusBarItemSink.update).not.toHaveBeenCalled();
        expect(sinks.statusBarItemSink.remove).not.toHaveBeenCalled();
        expect(rpcLogger.warn).not.toHaveBeenCalled();
    });

    it("without sinks everything is dropped silently — both on messages and on subprocess exit", async () => {
        const { peer, attached, rpcLogger } = attach(NO_SINKS);

        peer.notify("window.progress.start", { handle: 1, title: "Indexing" });
        peer.notify("window.progress.report", { handle: 1, message: "half", increment: 50 });
        peer.notify("window.progress.end", { handle: 9 });
        for (const [method, params] of WINDOW_NOTIFICATIONS.filter(([m]) => !m.startsWith("window.progress."))) {
            peer.notify(method, params);
        }
        await flushMicrotasks();

        expect(rpcLogger.warn).not.toHaveBeenCalled();
        expect(() => {
            attached.dispose();
        }).not.toThrow();
    });
});
