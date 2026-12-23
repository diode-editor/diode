import { DisposableStore, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../../base/common/uri.ts";
import { ConfigurationModel, isOverrideKey } from "../../../../../platform/configuration/common/configurationModel.ts";
import type { ConfigurationScope } from "../../../../../platform/configuration/common/configurationRegistry.ts";
import type { IConfigurationData } from "../../../../../platform/configuration/common/iConfigurationService.ts";
import {
    launchJsonPath,
    NO_FOLDER_RESOURCE_ERROR,
    tasksJsonPath,
} from "../../../../../platform/configuration/common/workspaceSettings.ts";
import { findWorkspaceFolder } from "../../../../../platform/workspace/common/workspaceFolder.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import type { IWireConfigurationUpdate, WireConfigurationTarget } from "../../../../api/common/wireTypes.ts";
import type { IExtensionHostContext, IExtensionHostCustomer } from "../../common/extensionHostCustomer.ts";
import type { IExtensionHostConfigProvider } from "../extensionHost.ts";
import { parseWireConfigurationUpdate } from "../hostWireParsers.ts";

/** Push model: `getConfiguration` in the subprocess is synchronous. */
export class ConfigurationCustomer implements IExtensionHostCustomer {
    private rpc: HostRpc | null = null;
    /** Keys of the changes held back until their new folder arrives with {@link pushWorkspaceFolders}. */
    private heldKeys: string[] = [];

    public constructor(private readonly configuration: IExtensionHostConfigProvider) {}

    /**
     * The handshake seed goes BEFORE the initial active-editor and the first activateExtension:
     * the extension already reads getConfiguration in activate().
     */
    public pushInitialState(): void {
        const workspaceFile = this.configuration.getWorkspaceFile();
        const { userRoamingDataHome } = this.configuration;
        this.rpc?.notify("workspace.initialize", {
            ...this.settings(),
            workspaceFolders: this.configuration.getWorkspaceFolders(),
            // A folder window has no such field: the structured-clone wire would carry an `undefined` one.
            ...(workspaceFile !== undefined ? { workspaceFile } : {}),
            ...(userRoamingDataHome !== undefined ? { userRoamingDataHome } : {}),
        });
    }

    /** Without a subprocess a no-op: the next one gets the folders in its seed. */
    public pushWorkspaceFolders(): void {
        this.rpc?.notify("workspace.foldersChanged", {
            ...this.settings(),
            workspaceFolders: this.configuration.getWorkspaceFolders(),
            ...(this.heldKeys.length > 0 ? { affectedKeys: this.heldKeys } : {}),
        });
        this.heldKeys = [];
    }

    public attach({ rpc }: IExtensionHostContext): IDisposable {
        this.rpc = rpc;
        this.heldKeys = [];
        const store = new DisposableStore();
        store.add(
            this.configuration.onDidChange((affectedKeys) => {
                const settings = this.settings();
                // The settings of a new folder come before the folder. An extension that rereads `workspaceFolders` on
                // the settings event (upstream's JSON and HTML clients) would miss it, so they go out together.
                const known = new Set(this.configuration.getWorkspaceFolders().map((folder) => folder.uri));
                if (settings.configuration.folders.some((folder) => !known.has(folder.uri))) {
                    this.heldKeys.push(...affectedKeys);
                    return;
                }
                rpc.notify("workspace.configurationChanged", { ...settings, affectedKeys });
            }),
        );
        // The service fires the event for its own write BEFORE the write promise resolves: after `await update()`
        // the extension already sees the value in `get()`, as upstream.
        store.add(
            rpc.handleRequest("configuration.update", async (params): Promise<null> => {
                const request = parseWireConfigurationUpdate(params);
                if (request === null) {
                    throw new Error(
                        "configuration.update: expected { key: string, value?, target?, resource?, languageId?, overrideInLanguage? }",
                    );
                }
                await this.writeConfiguration(request);
                return null;
            }),
        );
        store.add({
            dispose: () => {
                this.rpc = null;
            },
        });
        return store;
    }

    private settings(): { configuration: IConfigurationData; settingIds: string[] } {
        return {
            configuration: this.configuration.getSnapshot(),
            settingIds: [...this.configuration.getConfigurationScopes().keys()],
        };
    }

    /**
     * Upstream `mainThreadConfiguration` `writeConfiguration` plus the `ConfigurationEditing.validate` checks
     * the settings service lacks. A refusal is a rejected promise without a toast (upstream `donotNotifyError`).
     */
    private async writeConfiguration(request: IWireConfigurationUpdate): Promise<void> {
        const { key, value } = request;
        const scopes = this.configuration.getConfigurationScopes();
        const scope = scopes.get(key);
        const resource = request.resource === undefined ? undefined : Uri.parse(request.resource);
        const target: WireConfigurationTarget = request.target ?? this.deriveConfigurationTarget(scope, resource);
        // Writing into a `"[lang]"` section (condition as upstream `_updateValue`) is not supported: refuse rather than
        // write outside the section, which `get()` for the language would override anyway.
        if (
            request.languageId !== undefined &&
            (request.overrideInLanguage ?? this.hasLanguageOverride(key, request.languageId, target, resource))
        ) {
            throw new Error(
                `Unable to write ${key} to the "[${request.languageId}]" section: language-specific settings writes are not supported.`,
            );
        }
        // Only a registered key can be written; removal, language sections and the standalone `tasks` and `launch`
        // are allowed for any key.
        if (
            value !== undefined &&
            !scopes.has(key) &&
            !isOverrideKey(key) &&
            tasksJsonPath(key) === undefined &&
            launchJsonPath(key) === undefined
        ) {
            throw new Error(
                `Unable to write to ${targetLabel(target)} because ${key} is not a registered configuration.`,
            );
        }
        if (target === "workspaceFolder") {
            const folders = this.configuration.getWorkspaceFolders();
            // A workspace file without folders is an open workspace (upstream `WorkbenchState.WORKSPACE`).
            if (folders.length === 0 && this.configuration.getWorkspaceFile() === undefined) {
                throw new Error(
                    `Unable to write to ${targetLabel(target)} because no workspace is opened. Please open a workspace first and try again.`,
                );
            }
            if (folderOf(folders, resource) === undefined) throw new Error(NO_FOLDER_RESOURCE_ERROR);
        }
        await this.configuration.updateValue(key, value, target, resource);
    }

    /** Upstream `inspect(key, overrides).<target>.override !== undefined`. */
    private hasLanguageOverride(
        key: string,
        languageId: string,
        target: WireConfigurationTarget,
        resource: Uri | undefined,
    ): boolean {
        const data = this.configuration.getSnapshot();
        const layer = target === "workspaceFolder" ? folderOf(data.folders, resource)?.contents : data[target];
        return ConfigurationModel.fromRaw(layer).getOverride(languageId).get(key) !== undefined;
    }

    /** Upstream `mainThreadConfiguration` `deriveConfigurationTarget`. */
    private deriveConfigurationTarget(
        scope: ConfigurationScope | undefined,
        resource: Uri | undefined,
    ): WireConfigurationTarget {
        if (
            resource !== undefined &&
            this.configuration.getWorkspaceFile() !== undefined &&
            (scope === "resource" || scope === "language-overridable")
        ) {
            return "workspaceFolder";
        }
        return "workspace";
    }
}

function folderOf<T extends { readonly uri: string }>(folders: readonly T[], resource: Uri | undefined): T | undefined {
    if (resource === undefined) return undefined;
    return findWorkspaceFolder(
        folders.map((folder) => ({ uri: Uri.parse(folder.uri), folder })),
        resource,
    )?.folder;
}

/** Upstream `ConfigurationEditing` `stringifyTarget`. */
function targetLabel(target: WireConfigurationTarget): string {
    switch (target) {
        case "user":
            return "User Settings";
        case "workspace":
            return "Workspace Settings";
        case "workspaceFolder":
            return "Folder Settings";
    }
}
