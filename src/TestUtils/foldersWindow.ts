import * as path from "node:path";

import { Uri } from "../vs/base/common/uri.ts";
import type { ILanguageService } from "../vs/editor/common/languages/iLanguageService.ts";
import {
    ConfigurationRegistry,
    type IConfigurationPropertySchema,
} from "../vs/platform/configuration/common/configurationRegistry.ts";
import { loadConfiguration } from "../vs/platform/configuration/node/configurationService.ts";
import { resolveUserDataPaths } from "../vs/platform/environment/node/userDataPaths.ts";
import type { WireMarker } from "../vs/workbench/api/common/wireTypes.ts";
import type {
    ExtensionMementoValue,
    IExtensionStateStore,
} from "../vs/workbench/services/extensions/node/extensionStateStore.ts";
import type { IExtensionRegistration } from "../vs/workbench/services/extensions/node/iExtensionEntry.ts";

import { createExtensionTestHarness, type IExtensionHarness } from "./ExtensionTestHarness.ts";
import { createTempWorkspace } from "./TempWorkspace.ts";

/** A `.code-workspace` window over real files: every folder has its own `.diode/settings.json`. */
export interface IFoldersWindow {
    readonly harness: IExtensionHarness;
    path(name: string): string;
    /** The resource of a file, as requests address it. */
    uri(name: string): string;
    open(name: string): void;
    /** The markers last published for the file. */
    markers(name: string): readonly WireMarker[];
    /** Add/Remove Folder as the app does it: the settings of the new set first, then the folders. */
    setFolders(names: readonly string[]): Promise<void>;
    dispose(): Promise<void>;
}

export interface IFoldersWindowOptions {
    /** Relative to a temporary directory; the folders of the window are its subdirectories. */
    readonly files: Readonly<Record<string, string>>;
    readonly folders: readonly string[];
    readonly extension: IExtensionRegistration;
    readonly languageService: ILanguageService;
    /** Fired once the folders are set. */
    readonly activationEvent: string;
    readonly userSettings?: Readonly<Record<string, unknown>>;
}

/** Kept between the processes of the window, as the app keeps it. */
function memoryStateStore(): IExtensionStateStore {
    const values = new Map<string, ExtensionMementoValue>();
    const keyOf = (id: string, shared: boolean): string => `${String(shared)}/${id}`;
    return {
        get: (id, shared) => values.get(keyOf(id, shared)) ?? {},
        set: (id, shared, value) => {
            values.set(keyOf(id, shared), value);
        },
    };
}

const WORKSPACE_FILE = "w.code-workspace";

interface IConfigurationNode {
    readonly properties?: Record<string, IConfigurationPropertySchema>;
}

export async function openFoldersWindow(options: IFoldersWindowOptions): Promise<IFoldersWindow> {
    const { extension } = options;
    const userData = createTempWorkspace({ prefix: "diode-folders-user-" });
    const userPaths = resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir });
    userData.writeFile(path.relative(userData.dir, userPaths.settingsFile), JSON.stringify(options.userSettings ?? {}));
    const repo = createTempWorkspace({
        prefix: "diode-folders-",
        files: { [WORKSPACE_FILE]: "{}", ...options.files },
    });
    const registry = new ConfigurationRegistry();
    const { configuration } = (extension.manifest as { contributes?: { configuration?: unknown } }).contributes ?? {};
    for (const node of [configuration ?? []].flat() as IConfigurationNode[]) {
        registry.registerExtensionConfiguration(extension.id, node.properties ?? {});
    }
    const paths = (names: readonly string[]) => names.map((name) => repo.path(name));
    const file = repo.path(WORKSPACE_FILE);
    const service = await loadConfiguration(userPaths, undefined, undefined, registry, {
        folders: paths(options.folders),
        configuration: file,
    });
    const published = new Map<string, readonly WireMarker[]>();
    const harness = await createExtensionTestHarness({
        languageService: options.languageService,
        activateEvents: [],
        extensions: [extension],
        workspaceFolders: paths(options.folders),
        extensionConfigurationService: service,
        extensionState: memoryStateStore(),
        diagnosticsSink: (_owner, resource, markers) => published.set(resource, markers),
    });
    const uri = (name: string): string => Uri.file(repo.path(name)).toString();
    const setFolders = async (names: readonly string[]): Promise<void> => {
        await service.setWorkspace(paths(names), file);
        await harness.setWorkspaceFile(
            file,
            names.map((name) => ({ path: repo.path(name), name: path.basename(name) })),
        );
    };
    await setFolders(options.folders);
    await harness.host.activateByEvent(options.activationEvent);
    return {
        harness,
        path: (name) => repo.path(name),
        uri,
        open: (name) => {
            harness.group.openFile(repo.path(name));
        },
        markers: (name) => published.get(uri(name)) ?? [],
        setFolders,
        dispose: async () => {
            await harness.dispose();
            service.dispose();
            userData.dispose();
            repo.dispose();
        },
    };
}
