import type { IDisposable } from "../../../base/common/lifecycle.ts";
import type { Uri } from "../../../base/common/uri.ts";

/**
 * Read layers: registry defaults → user → profile → workspace → the folder of {@link IConfigurationOverrides.resource}.
 */
export interface IConfigurationService {
    /** Never `undefined`: the implementation replaces a value outside the schema (type, `enum`, `minimum`/`maximum`) with the default. */
    get<K extends keyof IConfigurationKeys>(key: K, overrides?: IConfigurationOverrides): IConfigurationKeys[K];
    /**
     * `T` is only a cast: the type of a value outside the app schema is not checked.
     * In a `"[<language>]"` section only core keys with `scope: "language-overridable"` apply.
     */
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T is a cast for foreign keys, like ConfigurationModel.get
    get<T>(key: string, overrides?: IConfigurationOverrides): T | undefined;

    /** A snapshot: mutating its objects does not reflect back into the model. */
    getValue(section?: string): unknown;

    /** Values as written, without schema validation. */
    getConfigurationData(): IConfigurationData;

    inspect<T>(key: string, overrides?: IConfigurationOverrides): IConfigurationInspectResult<T>;

    /** The event carries only keys whose value actually changed. */
    onDidChangeConfiguration(listener: (event: IConfigurationChangeEvent) => void): IDisposable;

    /**
     * The model updates immediately, before the disk write; `value: undefined` removes the key.
     * Writes are serialized, so concurrent calls do not lose each other. A key with `scope`
     * `application`/`machine` targeting the workspace and a key outside `FOLDER_SCOPES` targeting the folder
     * are rejected; reads would not place them there either (`filterWorkspaceSettings`).
     * `resource` picks the folder of the `workspaceFolder` target.
     */
    updateValue(key: string, value: unknown, target?: ConfigurationTarget, resource?: Uri): Promise<void>;

    /**
     * Upstream `reloadConfiguration`: rereads the files now, without waiting for the file watcher (a debug start
     * reads launch.json right after saving it). A service without files has nothing to reread.
     */
    reloadConfiguration?(): Promise<void>;

    /**
     * Runs `task` in the queue of {@link updateValue}: somebody else's read-modify-write of a file with settings in it
     * (the folders of a `.code-workspace`). It must not wait for an `updateValue`. Absent as
     * {@link reloadConfiguration} is.
     */
    queueWrite?(task: () => Promise<void>): Promise<void>;

    /**
     * The folders and the `.code-workspace` file to take the workspace layers from; resolves once they are read and
     * the event has fired. Absent as {@link reloadConfiguration} is.
     */
    setWorkspace?(folders: readonly string[], configuration?: string): Promise<void>;
}

export type ConfigurationTarget = "user" | "workspace" | "workspaceFolder";

/**
 * Empty in platform: `workbench/common/configuration` fills it (module augmentation);
 * a typo in a key falls through to the untyped `get<T>` overload and needs an explicit `T`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- extension point for module augmentation
export interface IConfigurationKeys {}

export interface IConfigurationData {
    readonly defaults: Readonly<Record<string, unknown>>;
    readonly user: Readonly<Record<string, unknown>>;
    /** Already stripped of keys whose `scope` is not allowed in the workspace. */
    readonly workspace: Readonly<Record<string, unknown>>;
    /** The layer of every workspace folder; the one of a folder window is the workspace layer again (as upstream). */
    readonly folders: readonly IFolderConfigurationData[];
}

export interface IFolderConfigurationData {
    /** `uri.toString()`: the data travels to the extension host. */
    readonly uri: string;
    readonly contents: Readonly<Record<string, unknown>>;
}

export interface IConfigurationInspectResult<T> {
    readonly default: T | undefined;
    readonly user: T | undefined;
    readonly profile: T | undefined;
    readonly workspace: T | undefined;
    /** The layer of the folder `overrides.resource` is in. */
    readonly workspaceFolder: T | undefined;
    readonly value: T | undefined;
}

export interface IConfigurationOverrides {
    readonly overrideIdentifier?: string;
    /**
     * Adds the layer of the deepest workspace folder it is in. Without it, or outside every folder, no folder layer
     * takes part, even with a single folder (as upstream).
     */
    readonly resource?: Uri;
}

export interface IConfigurationChangeEvent {
    readonly affectedKeys: readonly string[];
    readonly overrideIdentifiers: readonly string[];
    /** Whether the key or its prefix is affected; with `overrides`, whether the value read with them differs. */
    affectsConfiguration(key: string, overrides?: IConfigurationOverrides): boolean;
}
