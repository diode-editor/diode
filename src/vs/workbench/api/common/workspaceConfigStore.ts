import { Uri } from "../../../base/common/uri.ts";
import {
    diffOverrideIdentifiers,
    valuesEqual,
} from "../../../platform/configuration/common/configurationChangeEvent.ts";
import { ConfigurationModel, isOverrideKey } from "../../../platform/configuration/common/configurationModel.ts";
import type {
    IConfigurationData,
    IConfigurationOverrides,
} from "../../../platform/configuration/common/iConfigurationService.ts";
import { findWorkspaceFolder } from "../../../platform/workspace/common/workspaceFolder.ts";

/**
 * `get` is synchronous in extensions, so main-process layers arrive via push rather than RPC-per-get, the layers of
 * all folders at once, and are merged by the same {@link ConfigurationModel}. Not by the core's
 * `ConfigurationSnapshot`: it brings the schema validation along, and the subprocess does not know the core schemas —
 * the values come as written, without a `language-overridable` filter.
 */

export interface IConfigInspectResult {
    readonly key: string;
    readonly defaultValue: unknown;
    readonly globalValue: unknown;
    readonly workspaceValue: unknown;
    /** Of the folder the resource is in; without a resource there is none (as upstream). */
    readonly workspaceFolderValue: unknown;
    readonly value: unknown;
}

/** What {@link WorkspaceConfigStore.setData} replaced. */
export interface IConfigDataChange {
    /** The `[lang]` keys whose section changed for some folder or outside them: upstream counts them among the event's keys. */
    readonly languageKeys: readonly string[];
    /** Whether the value read with `overrides` differs between the old data and the new. */
    valueChanged(dottedKey: string, overrides: IConfigurationOverrides): boolean;
}

interface IFolderLayer {
    readonly uri: Uri;
    readonly layer: ConfigurationModel;
}

/** The merged layers of one push; those of a folder are merged when its resource is first read. */
class MergedLayers {
    private readonly folderModels = new Map<IFolderLayer, ConfigurationModel>();

    public constructor(
        private readonly shared: ConfigurationModel,
        private readonly folders: readonly IFolderLayer[],
    ) {}

    public model({ resource, overrideIdentifier }: IConfigurationOverrides = {}): ConfigurationModel {
        const folder = this.folderOf(resource);
        const model = folder === undefined ? this.shared : this.folderModel(folder);
        return overrideIdentifier === undefined ? model : model.override(overrideIdentifier);
    }

    public folderOf(resource: Uri | undefined): IFolderLayer | undefined {
        return resource === undefined ? undefined : findWorkspaceFolder(this.folders, resource);
    }

    /** The model outside the folders and the one of each folder. */
    public scopes(): IConfigurationOverrides[] {
        return [{}, ...this.folders.map(({ uri }) => ({ resource: uri }))];
    }

    private folderModel(folder: IFolderLayer): ConfigurationModel {
        let model = this.folderModels.get(folder);
        if (model === undefined) {
            model = ConfigurationModel.merge(this.shared, folder.layer);
            this.folderModels.set(folder, model);
        }
        return model;
    }
}

export class WorkspaceConfigStore {
    private defaults = ConfigurationModel.EMPTY;
    private user = ConfigurationModel.EMPTY;
    private workspace = ConfigurationModel.EMPTY;
    private merged = new MergedLayers(ConfigurationModel.EMPTY, []);
    private settingIds: ReadonlySet<unknown> = new Set();

    /** Anything that is not an object becomes an empty layer, and anything but an array no ids and no folders. */
    public setData(data: unknown, settingIds?: unknown): IConfigDataChange {
        const before = this.merged;
        this.settingIds = new Set<unknown>(Array.isArray(settingIds) ? settingIds : undefined);
        const layers: Partial<Record<keyof IConfigurationData, unknown>> = isPlainObject(data) ? data : {};
        this.defaults = ConfigurationModel.fromRaw(layers.defaults);
        this.user = ConfigurationModel.fromRaw(layers.user);
        this.workspace = ConfigurationModel.fromRaw(layers.workspace);
        const folders = (Array.isArray(layers.folders) ? (layers.folders as IConfigurationData["folders"]) : []).map(
            ({ uri, contents }) => ({ uri: Uri.parse(uri), layer: ConfigurationModel.fromRaw(contents) }),
        );
        const after = new MergedLayers(ConfigurationModel.merge(this.defaults, this.user, this.workspace), folders);
        this.merged = after;
        const languages = [...before.scopes(), ...after.scopes()].flatMap((scope) =>
            diffOverrideIdentifiers(before.model(scope), after.model(scope)),
        );
        return {
            languageKeys: [...new Set(languages)].map((identifier) => `[${identifier}]`),
            valueChanged: (key, overrides) =>
                !valuesEqual(this.value(before, key, overrides), this.value(after, key, overrides)),
        };
    }

    public get(dottedKey: string, overrides?: IConfigurationOverrides): unknown {
        return this.value(this.merged, dottedKey, overrides);
    }

    public inspect(dottedKey: string, overrides?: IConfigurationOverrides): IConfigInspectResult {
        return {
            key: dottedKey,
            defaultValue: this.defaults.get(dottedKey),
            globalValue: this.user.get(dottedKey),
            workspaceValue: this.workspace.get(dottedKey),
            workspaceFolderValue: this.merged.folderOf(overrides?.resource)?.layer.get(dottedKey),
            value: this.merged.model(overrides).get(dottedKey),
        };
    }

    /** VS Code exposes the section values as `WorkspaceConfiguration` fields. */
    public sectionKeys(section: string | undefined, overrides?: IConfigurationOverrides): string[] {
        const node = this.merged.model(overrides).getValue(section);
        return isPlainObject(node) ? Object.keys(node) : [];
    }

    private value(layers: MergedLayers, dottedKey: string, overrides?: IConfigurationOverrides): unknown {
        return isOverrideKey(dottedKey)
            ? this.languageSection(layers.model({ resource: overrides?.resource }), dottedKey)
            : layers.model(overrides).get(dottedKey);
    }

    /**
     * Upstream keeps `[lang]` in `contents`, so `get('[go]')` is the merged section keyed by setting ids.
     * Here the section arrives as a nested tree: a registered id is a setting whatever its value, and
     * an unregistered key (a removed extension's leftover) is guessed by {@link isSettingGroup}.
     * A combined `[a][b]` key is split into its languages on the way, so it has no section of its own.
     */
    private languageSection(merged: ConfigurationModel, key: string): Record<string, unknown> | undefined {
        const identifier = key.slice(1, -1);
        if (!merged.getOverrideIdentifiers().includes(identifier)) return undefined;
        const section: Record<string, unknown> = {};
        this.collectSettings(merged.getOverride(identifier).getValue() as Record<string, unknown>, "", section);
        return section;
    }

    private collectSettings(
        group: Readonly<Record<string, unknown>>,
        prefix: string,
        out: Record<string, unknown>,
    ): void {
        for (const [key, value] of Object.entries(group)) {
            const id = prefix + key;
            if (!this.settingIds.has(id) && isSettingGroup(value)) this.collectSettings(value, `${id}.`, out);
            else out[id] = value;
        }
    }
}

/**
 * For an unregistered key: a non-empty object whose keys all look like name segments is a group,
 * anything else is a value. An unregistered object-valued setting with such keys comes out split.
 */
function isSettingGroup(value: unknown): value is Record<string, unknown> {
    if (!isPlainObject(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every((key) => /^[A-Za-z][\w-]*$/.test(key));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
