/** The command name is shared with upstream and with typescript-language-server's `workspace/executeCommand`. */
export const CONFIGURE_PLUGIN_COMMAND = "_typescript.configurePlugin";

/** A running server; a new one comes on every start and restart. */
export interface IPluginConfigurationServer {
    send(pluginName: string, configuration: unknown): Promise<unknown>;
    log(message: string): void;
}

/**
 * Upstream's `PluginManager` configurations: the last one per plugin wins, and every (re)started server gets them
 * all again (`typescriptServiceClient.ts`, after `serviceStarted`): tsserver forgets them with its process.
 */
export class PluginConfigurations {
    private readonly configurations = new Map<string, unknown>();
    private server: IPluginConfigurationServer | undefined;

    /** Returns at once: the caller does not wait for the server, and a failed send only goes to the log. */
    public configure(pluginName: string, configuration: unknown): void {
        this.configurations.set(pluginName, configuration);
        if (this.server !== undefined) send(this.server, pluginName, configuration);
    }

    public serverStarted(server: IPluginConfigurationServer): void {
        this.server = server;
        for (const [pluginName, configuration] of this.configurations) send(server, pluginName, configuration);
    }

    /** Only the current server: a stopped one may report after its successor has started. */
    public serverStopped(server: IPluginConfigurationServer): void {
        if (this.server === server) this.server = undefined;
    }
}

function send(server: IPluginConfigurationServer, pluginName: string, configuration: unknown): void {
    server.send(pluginName, configuration).catch((err: unknown) => {
        server.log(`${CONFIGURE_PLUGIN_COMMAND}(${pluginName}) failed: ${String(err)}`);
    });
}

/** `ApiV0` of upstream's `src/api.ts` without `onCompletionAccepted`. */
export interface ITypeScriptApiV0 {
    configurePlugin(pluginId: string, configuration: unknown): void;
}

export interface ITypeScriptExtensionApi {
    getAPI(version: number): ITypeScriptApiV0 | undefined;
}

export function typeScriptExtensionApi(configurations: PluginConfigurations): ITypeScriptExtensionApi {
    return {
        getAPI: (version) =>
            version === 0
                ? {
                      configurePlugin: (pluginId, configuration) => {
                          configurations.configure(pluginId, configuration);
                      },
                  }
                : undefined,
    };
}
