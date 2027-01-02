import { describe, expect, it } from "vitest";

import { ContextKeyService } from "../../../platform/contextkey/common/contextKeyService.ts";
import type { ILogService, ILogSink } from "../../../platform/log/common/iLogService.ts";
import { LogLevel } from "../../../platform/log/common/logLevel.ts";
import { LogService } from "../../../platform/log/common/logService.ts";
import { RingBufferSink } from "../../../platform/log/common/ringBufferSink.ts";
import { OUTPUT_VIEW_ID } from "../../services/output/common/output.ts";
import { OutputChannelRegistry } from "../../services/output/common/outputChannelRegistry.ts";
import { OutputService } from "../../services/output/common/outputService.ts";
import { makeStubRpc } from "../common/testStubRpc.ts";
import { buildVscodeNamespace } from "../common/vscodeNamespace.ts";
import type { WireOutputLevel } from "../common/wireTypes.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { ExtensionOutputAdapter } from "./extensionOutputAdapter.ts";

// Real registry, log and OutputService: the wiring is what is under test.

function makeAdapter() {
    const logService = new LogService();
    const history = new RingBufferSink();
    logService.addSink(history as ILogSink);
    const registry = new OutputChannelRegistry();
    const outputService = new OutputService(history, logService as ILogService, registry, new ContextKeyService());
    const view = { shown: false, opens: 0, closes: 0 };
    const adapter = new ExtensionOutputAdapter(registry, logService as ILogService, outputService, {
        openView: (id) => {
            expect(id).toBe(OUTPUT_VIEW_ID);
            view.opens++;
            view.shown = true;
        },
        isViewShown: (id) => id === OUTPUT_VIEW_ID && view.shown,
        closeView: (id) => {
            expect(id).toBe(OUTPUT_VIEW_ID);
            view.closes++;
            view.shown = false;
        },
    });
    return { adapter, registry, history, logService, outputService, view };
}

/** Shape of an extension channel id: `extensions.<extension id>.<name slug>`. */
const CH = "extensions.diode.diode-lsp-typescript.typescript-diode";
const EXTENSION = "diode.diode-lsp-typescript";
const LABEL = "TypeScript (Diode)";

describe("ExtensionOutputAdapter", () => {
    it("first line lazily registers the channel (label = name), lines reach the history with their level", () => {
        const { adapter, registry, history } = makeAdapter();

        adapter.append(CH, LABEL, "info", "language server started");
        adapter.append(CH, LABEL, "error", "asDiagnostics failed");

        expect(registry.getChannels().some((c) => c.id === CH && c.label === LABEL)).toBe(true);
        const entries = history.getEntries(CH);
        expect(entries.map((e) => [e.level, e.message])).toEqual([
            [LogLevel.Info, "language server started"],
            [LogLevel.Error, "asDiagnostics failed"],
        ]);
    });

    it("[api:window.createOutputChannel] a log channel is listed on creation as an extension's; its lines obey its level", () => {
        const { adapter, logService, outputService } = makeAdapter();
        adapter.registerLog(CH, LABEL, EXTENSION);
        expect(outputService.getChannels().map((c) => c.id)).toEqual([CH]);
        expect(logService.getRegisteredChannels()).toEqual([{ id: CH, label: LABEL, extensionId: EXTENSION }]);

        adapter.append(CH, LABEL, "trace", "hidden");
        logService.setLevel(CH, LogLevel.Trace);
        adapter.append(CH, LABEL, "trace", "shown");
        expect(outputService.renderChannel(CH)).toMatch(/^\S+ \[trace\] shown\n$/);

        // Created again (a restarted extension host), it keeps its text and level; `clear` is allowed before a line.
        adapter.registerLog(CH, LABEL, EXTENSION);
        expect(logService.getLevel(CH)).toBe(LogLevel.Trace);
        adapter.clear(CH);
        expect(outputService.renderChannel(CH)).toBe("");
    });

    it("repeated lines do not duplicate registration; the first label is not overwritten", () => {
        const { adapter, registry } = makeAdapter();
        let registrations = 0;
        registry.onDidRegisterChannel(() => registrations++);

        adapter.append(CH, LABEL, "info", "a");
        adapter.append(CH, "Other label", "warn", "b");

        expect(registrations).toBe(1);
        expect(registry.getChannel(CH)?.label).toBe(LABEL);
    });

    it("two channels are independent", () => {
        const { adapter, registry, history } = makeAdapter();
        adapter.append(CH, LABEL, "info", "ts line");
        adapter.append("extensions.go", "Go", "warn", "go line");

        expect(registry.getChannel(CH)).toBeDefined();
        expect(registry.getChannel("extensions.go")).toBeDefined();
        expect(history.getEntries(CH)).toHaveLength(1);
        expect(history.getEntries("extensions.go")).toHaveLength(1);
    });

    it("show opens the panel and switches the active channel; works before the first line too", () => {
        const { adapter, registry, outputService, view } = makeAdapter();

        // show before the first line: the channel is registered lazily right here.
        adapter.show(CH, LABEL);
        expect(view.opens).toBe(1);
        expect(registry.getChannel(CH)?.label).toBe(LABEL);
        expect(outputService.getActiveChannelId()).toBe(CH);

        adapter.append("extensions.go", "Go", "info", "x");
        adapter.show("extensions.go", "Go");
        expect(view.opens).toBe(2);
        expect(outputService.getActiveChannelId()).toBe("extensions.go");
    });

    it("[api:OutputChannel.clear] clear empties the channel; later lines start over; the active panel learns it", () => {
        const { adapter, outputService } = makeAdapter();
        let clears = 0;
        outputService.onDidClearActiveChannel(() => clears++);
        adapter.append(CH, LABEL, "info", "a");
        adapter.append(CH, LABEL, "info", "b");
        adapter.show(CH, LABEL);

        adapter.clear(CH);
        expect(outputService.renderChannel(CH)).toBe("");
        expect(clears).toBe(1);

        adapter.append(CH, LABEL, "info", "next");
        expect(outputService.renderChannel(CH)).toMatch(/^\S+ \[info\] next\n$/);
    });

    it("clear of an inactive channel does not touch the panel; the window's own and other channels stay", () => {
        const { adapter, history, logService, outputService } = makeAdapter();
        let clears = 0;
        outputService.onDidClearActiveChannel(() => clears++);
        logService.createLogger("main").info("diode line");
        adapter.append(CH, LABEL, "info", "ts line");
        adapter.append("extensions.go", "Go", "info", "go line");
        outputService.showChannel("main");

        adapter.clear(CH);
        // A channel no extension created through this adapter is not the extension's to clear.
        adapter.clear("main");

        expect(history.getEntries(CH)).toEqual([]);
        expect(history.getEntries("extensions.go")).toHaveLength(1);
        expect(history.getEntries("main")).toHaveLength(1);
        expect(clears).toBe(0);
    });

    it("[api:OutputChannel.hide] hide closes the Output view only while it shows this channel", () => {
        const { adapter, view } = makeAdapter();
        adapter.append("extensions.go", "Go", "info", "x");

        // Not shown: nothing to close.
        adapter.hide(CH);
        expect(view.closes).toBe(0);

        adapter.show("extensions.go", "Go");
        adapter.hide(CH);
        expect(view.closes).toBe(0);

        adapter.show(CH, LABEL);
        adapter.hide(CH);
        expect(view.closes).toBe(1);
        expect(view.shown).toBe(false);
    });

    it("[api:window.createOutputChannel] a plain channel's text registers the channel with its language and goes to it as is", () => {
        const { adapter, registry, history, outputService } = makeAdapter();

        adapter.write(CH, LABEL, "Log", "Compiling...");
        adapter.write(CH, LABEL, "Log", " done\n");

        expect(registry.getChannel(CH)).toEqual({ id: CH, label: LABEL, languageId: "Log" });
        expect(outputService.renderChannel(CH)).toBe("Compiling... done\n");
        expect(history.getEntries(CH)).toEqual([]);
    });

    it("[api:window.createOutputChannel] show before the first text registers the plain channel's language", () => {
        const { adapter, registry } = makeAdapter();

        adapter.show(CH, LABEL, "json");
        adapter.write(CH, LABEL, "json", "{}");
        adapter.show("extensions.go", "Go");

        expect(registry.getChannel(CH)?.languageId).toBe("json");
        expect(registry.getChannel("extensions.go")).toEqual({ id: "extensions.go", label: "Go" });
    });

    it("[api:OutputChannel.clear] clear empties a plain channel's text", () => {
        const { adapter, outputService } = makeAdapter();
        adapter.write(CH, LABEL, "Log", "old");

        adapter.clear(CH);
        adapter.write(CH, LABEL, "Log", "new");

        expect(outputService.renderChannel(CH)).toBe("new");
    });
});

describe("ExtensionOutputAdapter — channels made by the extension API", () => {
    /** A real `vscode` namespace whose output notifications reach a real adapter, as the window customer routes them. */
    function makeExtensionWithWindow() {
        const window = makeAdapter();
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
        stub.fire("env.initialize", { machineId: "m", shell: "/bin/sh", appRoot: "/app", logLevel: LogLevel.Info });
        let delivered = 0;
        /** Everything the Output channel selector offers, as the panel shows it. */
        const panel = (): string => {
            for (const { method, params } of stub.notifies.slice(delivered)) {
                if (method === "output.append") {
                    const p = params as { channel: string; label: string; level: WireOutputLevel; value: string };
                    window.adapter.append(p.channel, p.label, p.level, p.value);
                } else if (method === "output.write") {
                    const p = params as { channel: string; label: string; languageId: string; value: string };
                    window.adapter.write(p.channel, p.label, p.languageId, p.value);
                }
            }
            delivered = stub.notifies.length;
            return window.outputService
                .getChannels()
                .map((c) => window.outputService.renderChannel(c.id))
                .join("\n");
        };
        return { vscode: namespace, panel };
    }

    it("[api:window.createOutputChannel] a plain and a { log: true } channel of the same name lose no text", () => {
        const { vscode, panel } = makeExtensionWithWindow();
        const plain = vscode.window.createOutputChannel("Same");
        const log = vscode.window.createOutputChannel("Same", { log: true });

        plain.appendLine("plain text");
        log.info("log line");
        plain.appendLine("more plain text");

        const shown = panel();
        expect(shown).toContain("plain text");
        expect(shown).toContain("more plain text");
        expect(shown).toMatch(/\d\d:\d\d:\d\d\.\d{3} \[info\] log line/);
    });
});
