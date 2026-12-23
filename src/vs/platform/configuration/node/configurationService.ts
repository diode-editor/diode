import * as fs from "node:fs";
import * as path from "node:path";

import { parse as parseJsonc, type ParseError, printParseErrorCode } from "jsonc-parser";

import { equals } from "../../../base/common/arrays.ts";
import { Emitter } from "../../../base/common/event.ts";
import { setProperty } from "../../../base/common/jsonEdit.ts";
import { combinedDisposable, Disposable, type IDisposable, MutableDisposable } from "../../../base/common/lifecycle.ts";
import { Uri } from "../../../base/common/uri.ts";
import { isFileNotFound } from "../../../base/node/fsErrors.ts";
import type { IUserDataPaths } from "../../environment/node/userDataPaths.ts";
import type { IFileWatcher } from "../../files/common/iFileWatcher.ts";
import type { ILogger } from "../../log/common/iLogger.ts";
import { WORKSPACE_FILE_SETTINGS_KEY } from "../../workspace/common/workspaceFile.ts";
import { findWorkspaceFolder } from "../../workspace/common/workspaceFolder.ts";
import { ConfigurationModel } from "../common/configurationModel.ts";
import type {
    ConfigurationRegistry,
    ConfigurationScope,
    IConfigurationPropertySchema,
} from "../common/configurationRegistry.ts";
import { ConfigurationSnapshot, type IFolderConfiguration } from "../common/configurationSnapshot.ts";
import { filterWorkspaceSettings, pickRegisteredSettings } from "../common/configurationValidation.ts";
import type {
    ConfigurationTarget,
    IConfigurationChangeEvent,
    IConfigurationData,
    IConfigurationInspectResult,
    IConfigurationKeys,
    IConfigurationOverrides,
    IConfigurationService,
} from "../common/iConfigurationService.ts";
import {
    APPLICATION_SCOPES,
    FOLDER_SCOPES,
    folderScopeWriteError,
    LAUNCH_CONFIGURATION_KEY,
    LAUNCH_INVALID_CONFIGURATION_ERROR,
    launchJsonPath,
    NO_FOLDER_RESOURCE_ERROR,
    NO_WORKSPACE_OPENED_ERROR,
    PROFILE_SCOPES,
    TASKS_CONFIGURATION_KEY,
    TASKS_DEFAULT,
    TASKS_FILE_NAME,
    TASKS_INVALID_CONFIGURATION_ERROR,
    tasksJsonPath,
    WORKSPACE_SCOPES,
    workspaceLaunchPath,
    workspaceScopeWriteError,
    workspaceSettingsPath,
    workspaceTasksPath,
} from "../common/workspaceSettings.ts";

interface ISettingsSource {
    readonly file: string;
    /** Key of the settings block inside the file (`settings` in `.code-workspace`); absent means the whole file. */
    readonly section: string | undefined;
    readonly scopes: readonly ConfigurationScope[];
    readonly ignoredReason: string;
    /**
     * The folder's `.diode/tasks.json`: the `tasks` section of the same layer. A `.code-workspace` file has none, its
     * section is its own top-level `tasks` block.
     */
    readonly tasksFile: string | undefined;
    /**
     * The folder's `.diode/launch.json`: the `launch` section of the same layer. A `.code-workspace` file has none,
     * its section is its own top-level `launch` block (upstream's standalone `launch` of `WorkspaceConfiguration`).
     */
    readonly launchFile: string | undefined;
}

interface IFolderSource {
    readonly uri: Uri;
    readonly source: ISettingsSource & { readonly tasksFile: string; readonly launchFile: string };
}

interface IWorkspaceSources {
    /** Absent in an empty window. */
    readonly workspace: ISettingsSource | undefined;
    /** In the workspace's order; the source of a folder window's one folder is the workspace source itself. */
    readonly folders: readonly IFolderSource[];
}

/**
 * Layers in ascending priority (like upstream's `ApplicationConfiguration`/`UserConfiguration`):
 *   1. registry defaults;
 *   2. user: `User/settings.json`; for a named profile, trimmed to `APPLICATION_SCOPES`;
 *   3. profile: the named profile's file, `PROFILE_SCOPES` keys;
 *   4. workspace: the folder's `.diode/settings.json` or the `settings` block of the `.code-workspace` file;
 *   5. workspaceFolder: only for a `.code-workspace` window: one per folder, its file's `FOLDER_SCOPES` keys, for
 *      reads with a resource inside the folder.
 *
 * The `tasks` section is standalone, as upstream's `WORKSPACE_STANDALONE_CONFIGURATIONS`: the layer of a folder
 * (and of the profile) takes it from its `tasks.json` next to `settings.json`, on top of the settings file, that of
 * a `.code-workspace` file from its `tasks` block. So is `launch`, of the workspace layers only.
 *
 * Broken JSONC yields an empty layer and a logged error: bootstrap must not fail because of settings.json.
 */
export class ConfigurationService extends Disposable implements IConfigurationService {
    private readonly defaultsLayer: ConfigurationModel;
    private userLayer: ConfigurationModel;
    private profileLayer: ConfigurationModel;
    private workspaceLayer = ConfigurationModel.EMPTY;
    /** In the workspace's order; the layer of a folder window's one folder is {@link workspaceLayer} itself. */
    private folders: readonly IFolderConfiguration[] = [];
    /** Replaced by a workspace change at once, ahead of the layers: these are applied when loaded. */
    private sources: IWorkspaceSources = { workspace: undefined, folders: [] };
    private snapshot: ConfigurationSnapshot;
    private readonly workspaceWatches = this.register(new MutableDisposable());
    private readonly fileWatcher: IFileWatcher | undefined;
    /** Read-modify-write cycles on one file must not overlap. */
    private writeQueue: Promise<void> = Promise.resolve();
    private readonly writeTargetPath: string | undefined;
    private readonly writesToProfileLayer: boolean;
    private readonly userSettingsPath: string | undefined;
    private readonly profileSettingsPath: string | undefined;
    /** The profile's `tasks.json` next to {@link writeTargetPath} (upstream `IUserDataProfile.tasksResource`). */
    private readonly userTasksPath: string | undefined;
    private readonly logger: ILogger | undefined;
    /** The set already reported by a warning: the profile file is reread on every write, so a repeat is noise. */
    private warnedProfileKeys: string | undefined;
    private readonly schemas: ReadonlyMap<string, IConfigurationPropertySchema>;
    private readonly scopes: ReadonlyMap<string, ConfigurationScope>;
    private readonly onDidChangeConfigurationEmitter = new Emitter<IConfigurationChangeEvent>();
    public readonly onDidChangeConfiguration = this.onDidChangeConfigurationEmitter.event;

    public constructor(input: {
        readonly defaultsLayer: ConfigurationModel;
        readonly userLayer: ConfigurationModel;
        readonly profileLayer: ConfigurationModel;
        /** Without it, writes are unavailable. */
        readonly writeTargetPath?: string;
        readonly writesToProfileLayer?: boolean;
        readonly userSettingsPath?: string;
        readonly profileSettingsPath?: string;
        readonly fileWatcher?: IFileWatcher;
        readonly logger?: ILogger;
        readonly schemas?: ReadonlyMap<string, IConfigurationPropertySchema>;
        readonly scopes?: ReadonlyMap<string, ConfigurationScope>;
    }) {
        super();
        this.defaultsLayer = input.defaultsLayer;
        this.writeTargetPath = input.writeTargetPath;
        this.writesToProfileLayer = input.writesToProfileLayer ?? false;
        this.userSettingsPath = input.userSettingsPath;
        this.profileSettingsPath = input.profileSettingsPath;
        this.userTasksPath =
            input.writeTargetPath === undefined
                ? undefined
                : path.join(path.dirname(input.writeTargetPath), TASKS_FILE_NAME);
        this.logger = input.logger;
        this.schemas = input.schemas ?? new Map();
        this.scopes = input.scopes ?? new Map();
        this.fileWatcher = input.fileWatcher;
        // Profile scope filters live here so bootstrap, reload and write share the same semantics.
        this.userLayer = this.toUserLayer(input.userLayer);
        this.profileLayer = this.toProfileLayer(input.profileLayer);
        this.snapshot = this.computeSnapshot();

        if (input.fileWatcher !== undefined) {
            this.startWatching(input.fileWatcher);
        }
    }

    private startWatching(fileWatcher: IFileWatcher): void {
        const paths = new Set<string>();
        if (this.userSettingsPath !== undefined) paths.add(this.userSettingsPath);
        if (this.profileSettingsPath !== undefined) paths.add(this.profileSettingsPath);
        if (this.userTasksPath !== undefined) paths.add(this.userTasksPath);
        for (const filePath of paths) {
            this.register(
                fileWatcher.watchFile(filePath, () => {
                    void this.reload();
                }),
            );
        }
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
            user: ConfigurationModel.merge(this.userLayer, this.profileLayer).toRaw(),
            workspace: this.workspaceLayer.toRaw(),
            folders: this.folders.map(({ uri, layer }) => ({ uri: uri.toString(), contents: layer.toRaw() })),
        };
    }

    public inspect<T>(key: string, overrides?: IConfigurationOverrides): IConfigurationInspectResult<T> {
        return {
            default: this.defaultsLayer.get<T>(key),
            user: this.userLayer.get<T>(key),
            profile: this.profileLayer.get<T>(key),
            workspace: this.workspaceLayer.get<T>(key),
            workspaceFolder: this.snapshot.folderLayer(overrides?.resource).get<T>(key),
            value: this.snapshot.model(overrides).get<T>(key),
        };
    }

    private computeSnapshot(): ConfigurationSnapshot {
        return new ConfigurationSnapshot(
            [this.defaultsLayer, this.userLayer, this.profileLayer, this.workspaceLayer],
            this.schemas,
            // A folder window's layer is among the layers already.
            this.folders.filter(({ layer }) => layer !== this.workspaceLayer),
        );
    }

    public reloadConfiguration(): Promise<void> {
        return this.reload();
    }

    public async reload(): Promise<void> {
        if (this.userSettingsPath !== undefined) {
            const tasksFile = this.writesToProfileLayer ? undefined : this.userTasksPath;
            this.userLayer = this.toUserLayer(await loadLayer(this.userSettingsPath, tasksFile, this.logger));
        }
        if (this.profileSettingsPath !== undefined) {
            this.profileLayer = this.toProfileLayer(
                await loadLayer(this.profileSettingsPath, this.userTasksPath, this.logger),
            );
        }
        await this.reloadWorkspace();
    }

    /** Dropped keys are not logged: this is normal inheritance, not a file error. */
    private toUserLayer(model: ConfigurationModel): ConfigurationModel {
        if (this.profileSettingsPath === undefined) return model;
        return pickRegisteredSettings(model, this.scopes, APPLICATION_SCOPES);
    }

    private toProfileLayer(model: ConfigurationModel): ConfigurationModel {
        const { model: filtered, excludedKeys } = filterWorkspaceSettings(model, this.scopes, PROFILE_SCOPES);
        const ignored =
            // Stryker disable next-line StringLiteral: key list separator in the log text
            excludedKeys.length > 0 && this.profileSettingsPath !== undefined ? excludedKeys.join(", ") : undefined;
        if (ignored !== undefined && ignored !== this.warnedProfileKeys) {
            this.logger?.warn(
                `${this.profileSettingsPath}: ignored settings that apply to all profiles (set them in the Default profile): ${ignored}`,
            );
        }
        this.warnedProfileKeys = ignored;
        return filtered;
    }

    /** The folders of `IWorkspace.folders`; `configuration` is the `.code-workspace` file, if the window has one. */
    public async setWorkspace(folders: readonly string[], configuration?: string): Promise<void> {
        const sources = workspaceSources(folders, configuration);
        if (sameSources(sources, this.sources)) return;
        this.sources = sources;
        // Cleared BEFORE the new watches are added: a file may move between the folder and the workspace layer
        // (window from a file → the same folder directly), and removing its old watch later would remove the new one.
        this.workspaceWatches.clear();
        this.workspaceWatches.value = this.watchSources(sources);
        await this.reloadWorkspace();
    }

    private watchSources({ workspace, folders }: IWorkspaceSources): IDisposable | undefined {
        const fileWatcher = this.fileWatcher;
        if (fileWatcher === undefined) return undefined;
        // A set: a folder window has one source for both.
        const sources = new Set([workspace, ...folders.map((folder) => folder.source)]);
        const files = [...sources].flatMap((source) => [source?.file, source?.tasksFile, source?.launchFile]);
        return combinedDisposable(
            ...files
                .filter((file) => file !== undefined)
                .map((file) =>
                    fileWatcher.watchFile(file, () => {
                        void this.reloadWorkspace();
                    }),
                ),
        );
    }

    private async reloadWorkspace(): Promise<void> {
        const sources = this.sources;
        const workspace = this.loadSourceLayer(sources.workspace);
        const [workspaceLayer, folders] = await Promise.all([
            workspace,
            Promise.all(
                sources.folders.map(async ({ uri, source }) => ({
                    uri,
                    layer: await (source === sources.workspace ? workspace : this.loadSourceLayer(source)),
                })),
            ),
        ]);
        // A load that finishes after the next workspace change does not apply its result.
        if (sources === this.sources) {
            this.workspaceLayer = workspaceLayer;
            this.folders = folders;
        }
        this.recompute();
    }

    private async loadSourceLayer(source: ISettingsSource | undefined): Promise<ConfigurationModel> {
        if (source === undefined) return ConfigurationModel.EMPTY;
        // The settings file, its tasks.json and its launch.json are read together; a workspace file is read once
        // for its `settings`, `tasks` and `launch` blocks.
        const [parsed, tasksContent, launchContent] = await Promise.all([
            readJsoncFile(source.file, this.logger),
            source.tasksFile === undefined ? undefined : readJsoncFile(source.tasksFile, this.logger),
            source.launchFile === undefined ? undefined : readJsoncFile(source.launchFile, this.logger),
        ]);
        const { model, excludedKeys } = filterWorkspaceSettings(
            ConfigurationModel.fromRaw(sectionOf(parsed, source.section)),
            this.scopes,
            source.scopes,
        );
        if (excludedKeys.length > 0) {
            this.logger?.warn(
                `${source.file}: ignored settings that ${source.ignoredReason}: ${excludedKeys.join(", ")}`,
            );
        }
        const launch = source.launchFile === undefined ? sectionOf(parsed, LAUNCH_CONFIGURATION_KEY) : launchContent;
        const tasks = source.tasksFile === undefined ? sectionOf(parsed, TASKS_CONFIGURATION_KEY) : tasksContent;
        return ConfigurationModel.merge(
            model,
            standaloneLayer(TASKS_CONFIGURATION_KEY, tasks),
            standaloneLayer(LAUNCH_CONFIGURATION_KEY, launch),
        );
    }

    /** An empty diff fires no event: reload after our own write stays silent. */
    private recompute(): void {
        const prev = this.snapshot;
        this.snapshot = this.computeSnapshot();
        const event = this.snapshot.changeFrom(prev);
        if (event !== null) this.onDidChangeConfigurationEmitter.fire(event);
    }

    public updateValue(
        key: string,
        value: unknown,
        // Stryker disable next-line StringLiteral: any target other than "workspace" writes to user; the default matters only to the type checker
        target: ConfigurationTarget = "user",
        resource?: Uri,
    ): Promise<void> {
        return this.queueWrite(() => this.doUpdateValue(key, value, target, resource));
    }

    public queueWrite(task: () => Promise<void>): Promise<void> {
        // Otherwise two concurrent edits of one file (extensions at startup) would read
        // the same content and the second would clobber the first. One failure does not break the queue.
        const write = this.writeQueue.then(task);
        this.writeQueue = write.catch(() => undefined);
        return write;
    }

    private async doUpdateValue(
        key: string,
        value: unknown,
        target: ConfigurationTarget,
        resource: Uri | undefined,
    ): Promise<void> {
        const jsonPath = tasksJsonPath(key);
        if (jsonPath !== undefined) {
            await this.updateTasksValue(jsonPath, value, target, resource);
            return;
        }
        const launchPath = launchJsonPath(key);
        if (launchPath !== undefined && (target === "workspace" || target === "workspaceFolder")) {
            await this.updateLaunchValue(launchPath, value, target, resource);
            return;
        }
        if (target === "workspace" || target === "workspaceFolder") {
            const source = target === "workspace" ? this.sources.workspace : this.folderSource(resource);
            if (source === undefined) throw new Error(NO_WORKSPACE_OPENED_ERROR);
            const scope = this.scopes.get(key);
            const scopeError =
                target === "workspace" ? workspaceScopeWriteError(key, scope) : folderScopeWriteError(key, scope);
            if (scopeError !== null) throw new Error(scopeError);
            await editSettingsFile(source.file, source.section === undefined ? [key] : [source.section, key], value);
            // Reread whole: the layer also holds the sections of `tasks.json` and `launch.json`.
            await this.reloadWorkspace();
            return;
        }

        if (this.writeTargetPath === undefined) return;
        // An `application` key is written to the Default profile and applies to all (upstream's `isSettingAppliedForAllProfiles`).
        const scope = this.scopes.get(key);
        // Stryker disable next-line ConditionalExpression: `scope !== undefined` is a type guard (includes(undefined) is false anyway); for Default `User/settings.json` is the write target, so both branches below match
        const toDefaultProfile = this.writesToProfileLayer && scope !== undefined && APPLICATION_SCOPES.includes(scope);
        const userSettingsPath = toDefaultProfile ? this.userSettingsPath : undefined;
        if (userSettingsPath !== undefined) {
            const model = await writeSettingsKey(userSettingsPath, key, value);
            this.userLayer = this.toUserLayer(model);
            this.recompute();
            return;
        }
        const model = await writeSettingsKey(this.writeTargetPath, key, value);
        if (this.writesToProfileLayer) {
            this.profileLayer = this.toProfileLayer(model);
        } else {
            this.userLayer = model;
        }
        this.recompute();
    }

    /** The source of the folder target: the folder `resource` is in. */
    private folderSource(resource: Uri | undefined): IFolderSource["source"] {
        const { workspace, folders } = this.sources;
        if (workspace === undefined) throw new Error(NO_WORKSPACE_OPENED_ERROR);
        // A folder window has one folder, no resource is needed to name it.
        const only = workspace.section === undefined ? folders.at(0) : undefined;
        const folder = resource === undefined ? only : findWorkspaceFolder(folders, resource);
        if (folder === undefined) throw new Error(NO_FOLDER_RESOURCE_ERROR);
        return folder.source;
    }

    /** The folder with the standalone files of the target: the workspace target is a folder window's only folder. */
    private standaloneSource(
        target: "workspace" | "workspaceFolder",
        resource: Uri | undefined,
    ): IFolderSource["source"] {
        return this.folderSource(target === "workspace" ? undefined : resource);
    }

    /**
     * The workspace target of a standalone key in a `.code-workspace` window is the section's block of that file;
     * `false` in any other window. A file with parse errors is refused even for the whole section: its other blocks
     * are at stake.
     */
    private async updateWorkspaceFileBlock(
        jsonPath: readonly string[],
        value: unknown,
        target: ConfigurationTarget,
        invalidContentError: string,
    ): Promise<boolean> {
        const { workspace } = this.sources;
        if (target !== "workspace" || workspace?.section === undefined) return false;
        await editJsonFile(workspace.file, jsonPath, value, { missingContent: "", invalidContentError });
        await this.reload();
        return true;
    }

    /** Upstream `ConfigurationEditing` for a standalone key: no scope checks, the edit goes to the tasks file. */
    private async updateTasksValue(
        jsonPath: readonly string[],
        value: unknown,
        target: ConfigurationTarget,
        resource: Uri | undefined,
    ): Promise<void> {
        const blockPath = [TASKS_CONFIGURATION_KEY, ...jsonPath];
        if (await this.updateWorkspaceFileBlock(blockPath, value, target, TASKS_INVALID_CONFIGURATION_ERROR)) return;
        const tasksFile = target === "user" ? this.userTasksPath : this.standaloneSource(target, resource).tasksFile;
        if (tasksFile === undefined) return;
        // Upstream creates a missing file with `TASKS_DEFAULT` (tab-indented) before the edit, and refuses to edit a
        // file with parse errors unless the edit replaces it whole (`hasParseErrors`).
        await editJsonFile(tasksFile, jsonPath, value, {
            missingContent: TASKS_DEFAULT,
            invalidContentError: jsonPath.length > 0 ? TASKS_INVALID_CONFIGURATION_ERROR : undefined,
        });
        await this.reload();
    }

    /**
     * As {@link updateTasksValue} for the launch file of the folder (a user `launch` is an ordinary settings key). A
     * missing file is created by the edit itself: upstream has no default content for it.
     */
    private async updateLaunchValue(
        jsonPath: readonly string[],
        value: unknown,
        target: "workspace" | "workspaceFolder",
        resource: Uri | undefined,
    ): Promise<void> {
        const blockPath = [LAUNCH_CONFIGURATION_KEY, ...jsonPath];
        if (await this.updateWorkspaceFileBlock(blockPath, value, target, LAUNCH_INVALID_CONFIGURATION_ERROR)) return;
        await editJsonFile(this.standaloneSource(target, resource).launchFile, jsonPath, value, {
            missingContent: "",
            invalidContentError: jsonPath.length > 0 ? LAUNCH_INVALID_CONFIGURATION_ERROR : undefined,
        });
        await this.reload();
    }
}

function workspaceSources(folders: readonly string[], configuration: string | undefined): IWorkspaceSources {
    const userOnly = "can be set only in User settings";
    const folderSources = folders.map((folder): IFolderSource => {
        const folderPath = path.resolve(folder);
        return {
            uri: Uri.file(folderPath),
            source: {
                file: workspaceSettingsPath(folderPath),
                section: undefined,
                scopes: configuration === undefined ? WORKSPACE_SCOPES : FOLDER_SCOPES,
                ignoredReason:
                    configuration === undefined
                        ? userOnly
                        : "cannot be applied in this workspace (set them in the workspace file)",
                tasksFile: workspaceTasksPath(folderPath),
                launchFile: workspaceLaunchPath(folderPath),
            },
        };
    });
    if (configuration === undefined) return { workspace: folderSources.at(0)?.source, folders: folderSources };
    return {
        workspace: {
            file: path.resolve(configuration),
            section: WORKSPACE_FILE_SETTINGS_KEY,
            scopes: WORKSPACE_SCOPES,
            ignoredReason: userOnly,
            tasksFile: undefined,
            launchFile: undefined,
        },
        folders: folderSources,
    };
}

/** By file: whether it is read whole or by the settings block depends on the file kind. */
function sameSources(a: IWorkspaceSources, b: IWorkspaceSources): boolean {
    const files = ({ workspace, folders }: IWorkspaceSources): (string | undefined)[] => [
        workspace?.file,
        ...folders.map(({ source }) => source.file),
    ];
    return equals(files(a), files(b));
}

/** `jsonPath` ends with a flat dotted key, as VS Code writes it: ONE segment, not `key.split(".")`. */
function editSettingsFile(filePath: string, jsonPath: readonly string[], value: unknown): Promise<string> {
    return editJsonFile(filePath, jsonPath, value, { missingContent: "", invalidContentError: undefined });
}

async function writeSettingsKey(filePath: string, key: string, value: unknown): Promise<ConfigurationModel> {
    const next = await editSettingsFile(filePath, [key], value);
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral,BooleanLiteral: parse errors are not read here, and the parser tolerates a trailing comma without the option too, so the model is the same
    return ConfigurationModel.fromRaw(parseJsonc(next, [], { allowTrailingComma: true }));
}

async function editJsonFile(
    filePath: string,
    jsonPath: readonly string[],
    value: unknown,
    options: {
        readonly missingContent: string;
        /** Defined: a file with parse errors is refused with this message instead of being edited. */
        readonly invalidContentError: string | undefined;
    },
): Promise<string> {
    let content = options.missingContent;
    try {
        content = await fs.promises.readFile(filePath, "utf-8");
    } catch (err) {
        if (!isFileNotFound(err)) throw err;
    }
    if (options.invalidContentError !== undefined) {
        const errors: ParseError[] = [];
        parseJsonc(content, errors, { allowTrailingComma: true, allowEmptyContent: true });
        if (errors.length > 0) throw new Error(options.invalidContentError);
    }

    const next = setProperty(content, [...jsonPath], value);

    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    // Stryker disable next-line StringLiteral: an empty encoding for writeFile is the same default utf-8
    await fs.promises.writeFile(filePath, next, "utf-8");
    return next;
}

function sectionOf(parsed: unknown, section: string | undefined): unknown {
    if (section === undefined) return parsed;
    return (parsed as Record<string, unknown> | null | undefined)?.[section];
}

/** Layers are read as is; the service itself applies profile scope filters. */
export async function loadConfiguration(
    paths: IUserDataPaths,
    logger?: ILogger,
    fileWatcher?: IFileWatcher,
    registry?: ConfigurationRegistry,
    /** Workspace layers are read BEFORE the first frame: the project's theme and `editor.*` apply immediately. */
    workspace?: { readonly folders: readonly string[]; readonly configuration?: string | undefined },
): Promise<ConfigurationService> {
    const defaultsLayer = ConfigurationModel.fromRaw(registry?.getDefaultConfiguration() ?? {});

    const userSettingsPath = path.join(paths.userDir, "settings.json");
    const tasksFile = path.join(path.dirname(paths.settingsFile), TASKS_FILE_NAME);
    const userLayer = await loadLayer(userSettingsPath, paths.isDefaultProfile ? tasksFile : undefined, logger);

    const profileSettingsPath = paths.isDefaultProfile ? undefined : paths.settingsFile;
    let profileLayer = ConfigurationModel.EMPTY;
    if (profileSettingsPath !== undefined) {
        profileLayer = await loadLayer(profileSettingsPath, tasksFile, logger);
    }

    const service = new ConfigurationService({
        defaultsLayer,
        userLayer,
        profileLayer,
        writeTargetPath: paths.settingsFile,
        writesToProfileLayer: !paths.isDefaultProfile,
        userSettingsPath,
        profileSettingsPath,
        fileWatcher,
        logger,
        schemas: registry?.getConfigurationProperties(),
        scopes: registry?.getConfigurationScopes(),
    });
    await service.setWorkspace(workspace?.folders ?? [], workspace?.configuration);
    return service;
}

/** A settings file with the `tasks` section of its `tasks.json` on top. */
async function loadLayer(
    settingsFile: string,
    tasksFile: string | undefined,
    logger: ILogger | undefined,
): Promise<ConfigurationModel> {
    const settings = await loadSettingsLayer(settingsFile, logger);
    if (tasksFile === undefined) return settings;
    const tasks = await readJsoncFile(tasksFile, logger);
    return ConfigurationModel.merge(settings, standaloneLayer(TASKS_CONFIGURATION_KEY, tasks));
}

/** Upstream reads a standalone file as the value of its section; a missing file or block gives no section. */
function standaloneLayer(section: string, content: unknown): ConfigurationModel {
    return content === undefined ? ConfigurationModel.EMPTY : ConfigurationModel.fromRaw({ [section]: content });
}

async function loadSettingsLayer(filePath: string, logger: ILogger | undefined): Promise<ConfigurationModel> {
    return ConfigurationModel.fromRaw(await readJsoncFile(filePath, logger));
}

/** `undefined` when the file is missing or unreadable. */
async function readJsoncFile(filePath: string, logger: ILogger | undefined): Promise<unknown> {
    let content: string;
    try {
        content = await fs.promises.readFile(filePath, "utf-8");
    } catch (err) {
        if (isFileNotFound(err)) return undefined;
        logger?.error(`Failed to read settings file ${filePath}`, err);
        return undefined;
    }

    const errors: ParseError[] = [];
    const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true });
    if (errors.length > 0) {
        for (const err of errors) {
            logger?.error(
                `JSONC parse error in ${filePath} at offset ${String(err.offset)}: ${printParseErrorCode(err.error)}`,
            );
        }
        // The parser's partial object is used, as in VS Code (best effort).
    }
    return parsed;
}
