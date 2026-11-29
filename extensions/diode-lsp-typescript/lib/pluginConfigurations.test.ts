import { describe, expect, it } from "vitest";

import {
    CONFIGURE_PLUGIN_COMMAND,
    type IPluginConfigurationServer,
    PluginConfigurations,
    typeScriptExtensionApi,
} from "./pluginConfigurations.ts";

interface IRecordingServer extends IPluginConfigurationServer {
    readonly sent: [string, unknown][];
    readonly logged: string[];
}

function recordingServer(failure?: Error): IRecordingServer {
    const sent: [string, unknown][] = [];
    const logged: string[] = [];
    return {
        sent,
        logged,
        send: (pluginName, configuration) => {
            sent.push([pluginName, configuration]);
            return failure === undefined ? Promise.resolve(null) : Promise.reject(failure);
        },
        log: (message) => logged.push(message),
    };
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("diode-lsp-typescript — pluginConfigurations", () => {
    it("the command name is upstream's", () => {
        expect(CONFIGURE_PLUGIN_COMMAND).toBe("_typescript.configurePlugin");
    });

    it("a configuration before the server starts is sent once it is running, the last one per plugin", () => {
        const configurations = new PluginConfigurations();
        configurations.configure("a", { enable: true });
        configurations.configure("b", 1);
        configurations.configure("a", { enable: false });
        const server = recordingServer();
        configurations.serverStarted(server);
        expect(server.sent).toEqual([
            ["a", { enable: false }],
            ["b", 1],
        ]);
    });

    it("a running server gets a configuration at once; a restarted one gets them all again", () => {
        const configurations = new PluginConfigurations();
        const first = recordingServer();
        configurations.serverStarted(first);
        configurations.configure("a", 1);
        expect(first.sent).toEqual([["a", 1]]);

        configurations.serverStopped(first);
        configurations.configure("b", 2);
        expect(first.sent).toEqual([["a", 1]]);

        const second = recordingServer();
        configurations.serverStarted(second);
        expect(second.sent).toEqual([
            ["a", 1],
            ["b", 2],
        ]);
    });

    it("a stopped predecessor reporting late does not detach the current server", () => {
        const configurations = new PluginConfigurations();
        const old = recordingServer();
        const current = recordingServer();
        configurations.serverStarted(old);
        configurations.serverStarted(current);
        configurations.serverStopped(old);
        configurations.configure("a", 1);
        expect(current.sent).toEqual([["a", 1]]);
    });

    it("a failed send goes to the log and not to the caller", async () => {
        const configurations = new PluginConfigurations();
        const failing = recordingServer(new Error("boom"));
        configurations.serverStarted(failing);
        expect(() => {
            configurations.configure("a", 1);
        }).not.toThrow();
        configurations.configure("b", 2);
        const restarted = recordingServer(new Error("down"));
        configurations.serverStarted(restarted);
        await flush();
        expect(failing.logged).toEqual([
            "_typescript.configurePlugin(a) failed: Error: boom",
            "_typescript.configurePlugin(b) failed: Error: boom",
        ]);
        expect(restarted.logged).toEqual([
            "_typescript.configurePlugin(a) failed: Error: down",
            "_typescript.configurePlugin(b) failed: Error: down",
        ]);
    });

    it("getAPI(0).configurePlugin is the command; other versions are undefined", () => {
        const configurations = new PluginConfigurations();
        const api = typeScriptExtensionApi((pluginId, configuration) => {
            configurations.configure(pluginId, configuration);
        });
        api.getAPI(0)?.configurePlugin("a", { enable: false });
        expect(api.getAPI(1)).toBeUndefined();
        expect(api.getAPI(-1)).toBeUndefined();
        const server = recordingServer();
        configurations.serverStarted(server);
        expect(server.sent).toEqual([["a", { enable: false }]]);
    });
});
