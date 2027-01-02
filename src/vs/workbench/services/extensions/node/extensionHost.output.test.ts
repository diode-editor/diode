import { describe, expect, it } from "vitest";

import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import type { ICommandService } from "../../../api/common/iCommandService.ts";
import type { IEditorOptionsService } from "../../../api/common/iEditorOptionsService.ts";
import type { IOutputSink } from "../../../api/common/iExtensionWindowSinks.ts";
import { createInProcessChannelPair } from "../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../api/common/rpcEndpoint.ts";

import { ExtensionHost } from "./extensionHost.ts";

const NOOP_EDITOR_OPTIONS = {
    setEditorOptions: () => undefined,
    getActiveEditorFilePath: () => null,
    getActiveEditorMeta: () => ({ uri: null, languageId: null, isDirty: false }),
    onActiveEditorChanged: () => ({ dispose: () => undefined }),
    onActiveEditorSelectionChanged: () => ({ dispose: () => undefined }),
    setActiveEditorSelections: () => undefined,
    applyActiveEditorEdits: () => true,
} as unknown as IEditorOptionsService;

const NOOP_COMMANDS = {
    execute: () => undefined,
    listCommandIds: () => [],
    registerProxy: () => ({ dispose: () => undefined }),
} as unknown as ICommandService;

function makeHost(withSink: boolean) {
    const events: {
        kind: string;
        channel: string;
        label?: string;
        level?: string;
        languageId?: string;
        extensionId?: string;
        value?: string;
    }[] = [];
    const sink: IOutputSink = {
        registerLog: (channel, label, extensionId) => events.push({ kind: "registerLog", channel, label, extensionId }),
        append: (channel, label, level, value) => events.push({ kind: "append", channel, label, level, value }),
        write: (channel, label, languageId, value) => events.push({ kind: "write", channel, label, languageId, value }),
        show: (channel, label, languageId) =>
            events.push({ kind: "show", channel, label, ...(languageId !== undefined ? { languageId } : {}) }),
        clear: (channel) => events.push({ kind: "clear", channel }),
        hide: (channel) => events.push({ kind: "hide", channel }),
    };
    const host = new ExtensionHost(NOOP_EDITOR_OPTIONS, NOOP_COMMANDS, withSink ? { outputSink: sink } : {});
    const [a, b] = createInProcessChannelPair();
    const hostRpc = new RpcEndpoint(a);
    const peer = new RpcEndpoint(b);
    (host as unknown as { installHostHandlers(rpc: RpcEndpoint): void }).installHostHandlers(hostRpc);
    return { host, peer, events };
}

describe("ExtensionHost — output channel sink (output.*, in-process)", () => {
    it("append and show reach the sink", async () => {
        const h = makeHost(true);
        h.peer.notify("output.registerLog", { channel: "extensions.ts", label: "TS (Diode)", extensionId: "a.ts" });
        h.peer.notify("output.append", {
            channel: "extensions.ts",
            label: "TS (Diode)",
            level: "warn",
            value: "slow tsserver",
        });
        h.peer.notify("output.show", { channel: "extensions.ts", label: "TS (Diode)" });
        h.peer.notify("output.write", {
            channel: "extensions.b",
            label: "Build",
            languageId: "Log",
            value: "Compiling",
        });
        h.peer.notify("output.show", { channel: "extensions.b", label: "Build", languageId: "Log" });
        h.peer.notify("output.clear", { channel: "extensions.ts" });
        h.peer.notify("output.hide", { channel: "extensions.ts" });
        await flushMicrotasks();

        expect(h.events).toEqual([
            { kind: "registerLog", channel: "extensions.ts", label: "TS (Diode)", extensionId: "a.ts" },
            { kind: "append", channel: "extensions.ts", label: "TS (Diode)", level: "warn", value: "slow tsserver" },
            { kind: "show", channel: "extensions.ts", label: "TS (Diode)" },
            { kind: "write", channel: "extensions.b", label: "Build", languageId: "Log", value: "Compiling" },
            { kind: "show", channel: "extensions.b", label: "Build", languageId: "Log" },
            { kind: "clear", channel: "extensions.ts" },
            { kind: "hide", channel: "extensions.ts" },
        ]);
    });

    it("malformed envelopes are ignored; no crash without a sink", async () => {
        const h = makeHost(true);
        h.peer.notify("output.registerLog", null);
        h.peer.notify("output.registerLog", { channel: "", label: "x" });
        h.peer.notify("output.registerLog", { channel: "c" });
        h.peer.notify("output.registerLog", { channel: "c", label: "" });
        h.peer.notify("output.append", null);
        h.peer.notify("output.append", { channel: "", label: "x", level: "info", value: "v" });
        h.peer.notify("output.append", { channel: "c", label: "", level: "info", value: "v" });
        h.peer.notify("output.append", { channel: "c", label: "x", level: "loud", value: "v" });
        h.peer.notify("output.append", { channel: "c", label: "x", level: "info", value: 42 });
        h.peer.notify("output.write", { channel: "c", label: "x", value: "v" });
        h.peer.notify("output.write", { channel: "c", label: "x", languageId: "", value: "v" });
        h.peer.notify("output.write", { channel: "c", label: "x", languageId: "Log", value: 42 });
        h.peer.notify("output.write", { channel: "c", label: "", languageId: "Log", value: "v" });
        h.peer.notify("output.show", { channel: "" });
        h.peer.notify("output.show", { channel: "c" });
        h.peer.notify("output.show", "junk");
        h.peer.notify("output.clear", { channel: "" });
        h.peer.notify("output.hide", "junk");
        await flushMicrotasks();
        expect(h.events).toEqual([]);

        const silent = makeHost(false);
        silent.peer.notify("output.registerLog", { channel: "c", label: "x", extensionId: "a.b" });
        silent.peer.notify("output.append", { channel: "c", label: "x", level: "info", value: "v" });
        silent.peer.notify("output.write", { channel: "c", label: "x", languageId: "Log", value: "v" });
        silent.peer.notify("output.show", { channel: "c", label: "x" });
        silent.peer.notify("output.clear", { channel: "c" });
        silent.peer.notify("output.hide", { channel: "c" });
        await flushMicrotasks();
        expect(silent.events).toEqual([]);
    });
});
