import { Emitter } from "../../../base/common/event.ts";
import type { Uri } from "../../../base/common/uri.ts";
import { findWorkspaceFolder } from "../../workspace/common/workspaceFolder.ts";

import { ConfigurationModel } from "./configurationModel.ts";
import type {
    ConfigurationRegistry,
    ConfigurationScope,
    IConfigurationPropertySchema,
} from "./configurationRegistry.ts";
import { ConfigurationSnapshot, type IFolderConfiguration } from "./configurationSnapshot.ts";
import { filterWorkspaceSettings } from "./configurationValidation.ts";
import type {
    ConfigurationTarget,
    IConfigurationChangeEvent,
    IConfigurationData,
    IConfigurationInspectResult,
    IConfigurationKeys,
    IConfigurationOverrides,
    IConfigurationService,
} from "./iConfigurationService.ts";
import {
    FOLDER_SCOPES,
    folderScopeWriteError,
    NO_FOLDER_RESOURCE_ERROR,
    NO_WORKSPACE_OPENED_ERROR,
    workspaceScopeWriteError,
} from "./workspaceSettings.ts";

/** A folder of a `.code-workspace` window with the contents of its settings file. */
export interface IInMemoryFolderSettings {
    readonly uri: Uri;
    readonly settings: Record<string, unknown>;
    /** The contents of its `launch.json`: as in the real service, scopes do not apply to it. */
    readonly launch?: unknown;
}

/**
 * No profile: a single user layer. The folder target writes to the folder of its resource; without `folders` (a folder
 * window) to the workspace layer, with the folder's scope check.
 */
export class InMemoryConfigurationService implements IConfigurationService {
    private readonly defaultsLayer: ConfigurationModel;
    private readonly schemas: ReadonlyMap<string, IConfigurationPropertySchema>;
    private readonly scopes: ReadonlyMap<string, ConfigurationScope>;
    /** In settings.json shape: a write replaces the whole key, as in the file. */
    private readonly userSettings: Record<string, unknown>;
    /** `null` means no folder is open. */
    private readonly workspaceSettings: Record<string, unknown> | null;
    private userLayer: ConfigurationModel;
    private workspaceLayer: ConfigurationModel;
    private snapshot: ConfigurationSnapshot;
    private readonly onDidChangeConfigurationEmitter = new Emitter<IConfigurationChangeEvent>();
    public readonly onDidChangeConfiguration = this.onDidChangeConfigurationEmitter.event;

    /**
     * @param workspace omitted means no folder is open (an empty `{}` means open).
     * @param folders the folder layers of a `.code-workspace` window.
     */
    public constructor(
        registry?: ConfigurationRegistry,
        initial: Readonly<Record<string, unknown>> = {},
        workspace?: Readonly<Record<string, unknown>>,
        private readonly folders: readonly IInMemoryFolderSettings[] = [],
    ) {
        this.defaultsLayer = ConfigurationModel.fromRaw(registry?.getDefaultConfiguration() ?? {});
        this.schemas = registry?.getConfigurationProperties() ?? new Map();
        this.scopes = registry?.getConfigurationScopes() ?? new Map();
        this.userSettings = { ...initial };
        this.userLayer = ConfigurationModel.fromRaw(this.userSettings);
        this.workspaceSettings = workspace === undefined ? null : { ...workspace };
        this.workspaceLayer = this.computeWorkspaceLayer();
        this.snapshot = this.computeSnapshot();
    }

    private computeWorkspaceLayer(): ConfigurationModel {
        // Stryker disable next-line ConditionalExpression: fromRaw(null) is the same empty layer; the branch is for the type checker
        if (this.workspaceSettings === null) return ConfigurationModel.EMPTY;
        return filterWorkspaceSettings(ConfigurationModel.fromRaw(this.workspaceSettings), this.scopes).model;
    }

    private computeSnapshot(): ConfigurationSnapshot {
        return new ConfigurationSnapshot(
            [this.defaultsLayer, this.userLayer, this.workspaceLayer],
            this.schemas,
            this.folderLayers(),
        );
    }

    private folderLayers(): IFolderConfiguration[] {
        return this.folders.map(({ uri, settings, launch }) => ({
            uri,
            layer: ConfigurationModel.merge(
                filterWorkspaceSettings(ConfigurationModel.fromRaw(settings), this.scopes, FOLDER_SCOPES).model,
                ConfigurationModel.fromRaw(launch === undefined ? {} : { launch }),
            ),
        }));
    }

    public get<K extends keyof IConfigurationKeys>(key: K, overrides?: IConfigurationOverrides): IConfigurationKeys[K];
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T is a cast for foreign keys, like ConfigurationModel.get
    public get<T>(key: string, overrides?: IConfigurationOverrides): T | undefined;
    public get<T>(key: string, overrides?: IConfigurationOverrides): T | undefined {
        return this.snapshot.model(overrides).get<T>(key);
    }

    public getValue(section?: string): unknown {
        return this.snapshot.model().getValue(section);
    }

    public getConfigurationData(): IConfigurationData {
        return {
            defaults: this.defaultsLayer.toRaw(),
            user: this.userLayer.toRaw(),
            workspace: this.workspaceLayer.toRaw(),
            folders: this.folderLayers().map(({ uri, layer }) => ({ uri: uri.toString(), contents: layer.toRaw() })),
        };
    }

    public inspect<T>(key: string, overrides?: IConfigurationOverrides): IConfigurationInspectResult<T> {
        return {
            default: this.defaultsLayer.get<T>(key),
            user: this.userLayer.get<T>(key),
            profile: undefined,
            workspace: this.workspaceLayer.get<T>(key),
            workspaceFolder: this.snapshot.folderLayer(overrides?.resource).get<T>(key),
            value: this.snapshot.model(overrides).get<T>(key),
        };
    }

    public updateValue(
        key: string,
        value: unknown,
        // Stryker disable next-line StringLiteral: any target other than "workspace" writes to user; the default matters only to the type checker
        target: ConfigurationTarget = "user",
        resource?: Uri,
    ): Promise<void> {
        const prev = this.snapshot;
        if (target === "workspace" || target === "workspaceFolder") {
            if (this.workspaceSettings === null) return Promise.reject(new Error(NO_WORKSPACE_OPENED_ERROR));
            const scope = this.scopes.get(key);
            const scopeError =
                target === "workspace" ? workspaceScopeWriteError(key, scope) : folderScopeWriteError(key, scope);
            if (scopeError !== null) return Promise.reject(new Error(scopeError));
            const folder =
                target === "workspaceFolder" && resource !== undefined
                    ? findWorkspaceFolder(this.folders, resource)
                    : undefined;
            // As in the real service: with folder layers, the folder target has to name one.
            if (target === "workspaceFolder" && this.folders.length > 0 && folder === undefined) {
                return Promise.reject(new Error(NO_FOLDER_RESOURCE_ERROR));
            }
            writeKey(folder?.settings ?? this.workspaceSettings, key, value);
            this.workspaceLayer = this.computeWorkspaceLayer();
        } else {
            writeKey(this.userSettings, key, value);
            this.userLayer = ConfigurationModel.fromRaw(this.userSettings);
        }
        this.snapshot = this.computeSnapshot();
        const event = this.snapshot.changeFrom(prev);
        if (event !== null) this.onDidChangeConfigurationEmitter.fire(event);
        return Promise.resolve();
    }
}

function writeKey(settings: Record<string, unknown>, key: string, value: unknown): void {
    if (value === undefined) {
        Reflect.deleteProperty(settings, key);
    } else {
        settings[key] = value;
    }
}
