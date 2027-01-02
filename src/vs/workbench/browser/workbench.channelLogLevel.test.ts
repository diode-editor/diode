import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { createAppTestHarness } from "../../../TestUtils/AppTestHarness.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";
import { IEnvironmentServiceDIToken } from "../../platform/environment/common/environment.ts";
import type { ILogService } from "../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { LogLevel } from "../../platform/log/common/logLevel.ts";
import { LogService } from "../../platform/log/common/logService.ts";
import { RingBufferSink } from "../../platform/log/common/ringBufferSink.ts";
import { applyStartupLogLevels } from "../../platform/log/node/argvLogLevels.ts";
import { ExtensionOutputAdapter } from "../api/browser/extensionOutputAdapter.ts";
import type { HostRpc } from "../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../api/common/rpcEndpoint.ts";
import { buildVscodeNamespace } from "../api/common/vscodeNamespace.ts";
import { LogLevel as ApiLogLevel } from "../api/common/vscodeTypes.ts";
import { createNodeExtHostDisk } from "../api/node/extHostDisk.ts";
import { EnvCustomer, fallbackExtensionHostEnvironment } from "../services/extensions/node/customers/envCustomer.ts";
import { WindowCustomer } from "../services/extensions/node/customers/windowCustomer.ts";
import { DefaultLogLevelsServiceDIToken } from "../services/log/common/defaultLogLevels.ts";
import { LogHistoryDIToken, OutputChannelRegistryDIToken } from "../services/output/common/output.ts";
import { OutputServiceDIToken } from "../services/output/common/outputService.ts";

import { QuickInputComponentDIToken } from "./parts/quickinput/quickInputComponent.ts";
import { ViewsServiceDIToken } from "./parts/views/viewsService.ts";

function createWindow() {
    const logService = new LogService();
    const history = new RingBufferSink();
    logService.addSink(history);
    const h = createAppTestHarness({
        size: new Size(120, 40),
        containerOverrides: (container) => {
            container.bind(ILogServiceDIToken, () => logService);
            container.bind(LogHistoryDIToken, () => history);
        },
    });
    const outputSink = new ExtensionOutputAdapter(
        h.container.get(OutputChannelRegistryDIToken),
        logService,
        h.container.get(OutputServiceDIToken),
        h.container.get(ViewsServiceDIToken),
    );
    const frame = (): string => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };
    const quickInput = h.container.get(QuickInputComponentDIToken);
    const pick = async (label: string): Promise<void> => {
        quickInput.view.setActiveIndex(quickInput.view.items.findIndex((item) => item.label === label));
        h.testApp.sendKey("Enter");
        await flushMicrotasks();
    };
    return { h, logService, outputSink, frame, pick };
}

/** One extension host: a real `vscode` namespace over RPC to the window's real customers. */
function startExtensionHost(logService: ILogService, outputSink: ExtensionOutputAdapter) {
    const [host, subprocess] = createInProcessChannelPair();
    const hostRpc: HostRpc = new RpcEndpoint(host);
    const context = { rpc: hostRpc, logger: undefined };
    const { namespace, owner } = buildVscodeNamespace(new RpcEndpoint(subprocess), createNodeExtHostDisk());
    new WindowCustomer({
        progressSink: undefined,
        outputSink,
        statusBarItemSink: undefined,
        quickInputSink: undefined,
        notificationSink: undefined,
    }).attach(context);
    const env = new EnvCustomer(undefined, undefined, {
        ...fallbackExtensionHostEnvironment(),
        logLevels: logService,
    });
    env.attach(context);
    env.pushInitialState();
    return { vscode: namespace, owner };
}

describe("Developer: Set Log Level... — an extension's channel, from the command to the Output panel", () => {
    it("[api:LogOutputChannel.logLevel] [api:LogOutputChannel.onDidChangeLogLevel] [api:env.logLevel] Trace for one channel shows its trace lines only", async () => {
        const { h, logService, outputSink, frame, pick } = createWindow();
        try {
            const { vscode } = startExtensionHost(logService, outputSink);
            await flushMicrotasks();
            const demo = vscode.window.createOutputChannel("Demo", { log: true });
            const other = vscode.window.createOutputChannel("Other", { log: true });
            const seen: ApiLogLevel[] = [];
            demo.onDidChangeLogLevel((level) => seen.push(level));
            demo.trace("before");
            demo.show();
            await flushMicrotasks();

            h.commands.execute("workbench.action.setLogLevel");
            await pick("Demo");
            await pick("Trace");
            demo.trace("demo trace");
            other.trace("other trace");
            await flushMicrotasks();

            expect(frame()).toContain("[trace] demo trace");
            expect(frame()).not.toContain("before");
            expect(demo.logLevel).toBe(ApiLogLevel.Trace);
            expect(seen).toEqual([ApiLogLevel.Trace]);
            expect(vscode.env.logLevel).toBe(ApiLogLevel.Info);
            other.show();
            await flushMicrotasks();
            expect(frame()).not.toContain("other trace");

            // A restarted (or a second) extension host gets the channel's level before its first line.
            const { vscode: restarted } = startExtensionHost(logService, outputSink);
            await flushMicrotasks();
            const again = restarted.window.createOutputChannel("Demo", { log: true });
            again.trace("after restart");
            again.show();
            await flushMicrotasks();
            expect(frame()).toContain("[trace] after restart");
        } finally {
            h.dispose();
        }
    });

    it.each([
        ["βήτα", "γάμμα"],
        ["C", "C++"],
    ])(
        "lists log channels %s and %s of one extension separately and sets the level of the picked one only",
        async (picked, left) => {
            const { h, logService, outputSink, frame, pick } = createWindow();
            try {
                const { vscode } = startExtensionHost(logService, outputSink);
                await flushMicrotasks();
                const pickedChannel = vscode.window.createOutputChannel(picked, { log: true });
                const leftChannel = vscode.window.createOutputChannel(left, { log: true });
                await flushMicrotasks();

                h.commands.execute("workbench.action.setLogLevel");
                const lines = frame()
                    .split("\n")
                    .map(
                        (line) =>
                            line
                                .replaceAll("│", " ")
                                .trim()
                                .split(/\s{2,}/)[0],
                    );
                expect(lines).toContain(picked);
                expect(lines).toContain(left);
                await pick(picked);
                await pick("Trace");

                expect(pickedChannel.logLevel).toBe(ApiLogLevel.Trace);
                expect(leftChannel.logLevel).toBe(ApiLogLevel.Info);
            } finally {
                h.dispose();
            }
        },
    );

    it("[api:LogOutputChannel.logLevel] [api:env.logLevel] the saved default levels are there on the next launch, from the first line", async () => {
        const { h, logService, outputSink, frame } = createWindow();
        try {
            const { argvResource } = h.container.get(IEnvironmentServiceDIToken);
            const defaults = h.container.get(DefaultLogLevelsServiceDIToken);
            const first = startExtensionHost(logService, outputSink);
            await flushMicrotasks();
            const create = (host: typeof first, name: string) =>
                host.owner.runAs("Test.Demo", () => host.vscode.window.createOutputChannel(name, { log: true }));
            const demo = create(first, "Demo");
            await flushMicrotasks();
            await defaults.setDefaultLogLevel(LogLevel.Debug);
            await defaults.setDefaultLogLevel(LogLevel.Trace, "test.demo");
            await flushMicrotasks();
            expect([first.vscode.env.logLevel, demo.logLevel]).toEqual([ApiLogLevel.Debug, ApiLogLevel.Trace]);

            const next = createWindow();
            try {
                applyStartupLogLevels(next.logService, argvResource, []);
                const second = startExtensionHost(next.logService, next.outputSink);
                await flushMicrotasks();
                const again = create(second, "Demo");
                again.trace("first line");
                again.show();
                const other = second.owner.runAs("test.other", () =>
                    second.vscode.window.createOutputChannel("Other", { log: true }),
                );
                await flushMicrotasks();
                expect([second.vscode.env.logLevel, again.logLevel, other.logLevel]).toEqual([
                    ApiLogLevel.Debug,
                    ApiLogLevel.Trace,
                    ApiLogLevel.Debug,
                ]);
                expect(next.frame()).toContain("[trace] first line");
                expect(frame()).not.toContain("first line");
            } finally {
                next.h.dispose();
            }
        } finally {
            h.dispose();
        }
    });
});
