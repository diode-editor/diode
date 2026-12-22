import type { Uri } from "../../../base/common/uri.ts";
import { findWorkspaceFolder } from "../../workspace/common/workspaceFolder.ts";

import {
    createConfigurationChangeEvent,
    diffConfigurationKeys,
    diffOverrideIdentifiers,
    valuesEqual,
} from "./configurationChangeEvent.ts";
import { ConfigurationModel } from "./configurationModel.ts";
import type { IConfigurationPropertySchema } from "./configurationRegistry.ts";
import { languageConfiguration, sanitizeConfiguration } from "./configurationValidation.ts";
import type { IConfigurationChangeEvent, IConfigurationOverrides } from "./iConfigurationService.ts";

export interface IFolderConfiguration {
    readonly uri: Uri;
    readonly layer: ConfigurationModel;
}

/**
 * `merged` is the raw merge of `layers` (lowest first, the same layers every time); read models are schema-validated,
 * per-language and per-folder ones lazily. A change is diffed layer by layer, as upstream's
 * `compareAndUpdate*Configuration`: a key added with its default value leaves `merged` as it was, yet `inspect()`
 * sees it.
 */
export class ConfigurationSnapshot {
    private readonly base: ConfigurationModel;
    private readonly languages = new Map<string, ConfigurationModel>();
    private readonly folderSnapshots = new Map<IFolderConfiguration, ConfigurationSnapshot>();

    public readonly merged: ConfigurationModel;

    public constructor(
        private readonly layers: readonly ConfigurationModel[],
        private readonly schemas: ReadonlyMap<string, IConfigurationPropertySchema>,
        /** Layers on top of `layers`, each for the resources of its own folder only. */
        private readonly folders: readonly IFolderConfiguration[] = [],
    ) {
        this.merged = ConfigurationModel.merge(...layers);
        this.base = sanitizeConfiguration(this.merged, schemas);
    }

    public model(overrides?: IConfigurationOverrides): ConfigurationModel {
        const folder = this.folderOf(overrides?.resource);
        if (folder !== undefined) return this.folderSnapshot(folder).languageModel(overrides?.overrideIdentifier);
        return this.languageModel(overrides?.overrideIdentifier);
    }

    /** The layer of the deepest folder `resource` is in; empty outside every folder. */
    public folderLayer(resource: Uri | undefined): ConfigurationModel {
        return this.folderOf(resource)?.layer ?? ConfigurationModel.EMPTY;
    }

    public changeFrom(prev: ConfigurationSnapshot): IConfigurationChangeEvent | null {
        const uris = new Set([...prev.folders, ...this.folders].map((folder) => folder.uri.toString()));
        const pairs = [
            ...this.layers.map((layer, i) => [prev.layers[i], layer] as const),
            // An added or a removed folder changes the keys it holds.
            ...[...uris].map((uri) => [prev.layerAt(uri), this.layerAt(uri)] as const),
        ];
        const affectedKeys = new Set(pairs.flatMap(([before, after]) => diffConfigurationKeys(before, after)));
        if (affectedKeys.size === 0) return null;
        const identifiers = new Set(pairs.flatMap(([before, after]) => diffOverrideIdentifiers(before, after)));
        return createConfigurationChangeEvent(
            [...affectedKeys],
            [...identifiers],
            (key, overrides) => !valuesEqual(prev.model(overrides).get(key), this.model(overrides).get(key)),
        );
    }

    private languageModel(identifier: string | undefined): ConfigurationModel {
        // Stryker disable next-line ConditionalExpression: without a language the section path yields an equal model (no section); the branch saves a rebuild
        if (identifier === undefined) return this.base;
        let model = this.languages.get(identifier);
        if (model === undefined) {
            model = languageConfiguration(this.merged, identifier, this.schemas);
            this.languages.set(identifier, model);
        }
        return model;
    }

    private folderOf(resource: Uri | undefined): IFolderConfiguration | undefined {
        return resource === undefined ? undefined : findWorkspaceFolder(this.folders, resource);
    }

    private folderSnapshot(folder: IFolderConfiguration): ConfigurationSnapshot {
        let snapshot = this.folderSnapshots.get(folder);
        if (snapshot === undefined) {
            snapshot = new ConfigurationSnapshot([...this.layers, folder.layer], this.schemas);
            this.folderSnapshots.set(folder, snapshot);
        }
        return snapshot;
    }

    private layerAt(uri: string): ConfigurationModel {
        return this.folders.find((folder) => folder.uri.toString() === uri)?.layer ?? ConfigurationModel.EMPTY;
    }
}
