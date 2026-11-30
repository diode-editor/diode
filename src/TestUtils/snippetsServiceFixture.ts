import * as nodePath from "node:path";

import { vi } from "vitest";

import { Emitter } from "../vs/base/common/event.ts";
import { Disposable, toDisposable } from "../vs/base/common/lifecycle.ts";
import { Uri } from "../vs/base/common/uri.ts";
import { NULL_LANGUAGE_CONFIGURATION_SERVICE } from "../vs/editor/common/languages/iLanguageConfigurationService.ts";
import type { ILanguageService } from "../vs/editor/common/languages/iLanguageService.ts";
import { FileService } from "../vs/platform/files/common/fileService.ts";
import { InMemoryFileSystemProvider } from "../vs/platform/files/common/inMemoryFileSystemProvider.ts";
import type { ITreeFileChange, ITreeFileWatcher } from "../vs/platform/files/common/iTreeFileWatcher.ts";
import { NULL_LOG_SERVICE } from "../vs/platform/log/common/nullLogService.ts";
import type { IUserDataProfile } from "../vs/platform/userDataProfile/common/userDataProfile.ts";
import type { IWorkspaceContextService } from "../vs/platform/workspace/common/iWorkspaceContextService.ts";
import { SnippetsService } from "../vs/workbench/contrib/snippets/browser/snippetsService.ts";
import type { CompletionService } from "../vs/workbench/contrib/suggest/browser/completionService.ts";
import type { IEditorService } from "../vs/workbench/services/editor/common/editorService.ts";

import { makeLogger } from "./configurationLayersFixture.ts";

export const SNIPPETS_HOME = "/user/snippets";

export interface ISnippetsServiceFixture {
    readonly service: SnippetsService;
    /** In memory; the user's snippets folder is {@link SNIPPETS_HOME}. */
    readonly files: FileService;
    /** The `snippets` channel. */
    readonly logger: ReturnType<typeof makeLogger>;
    /** The service's `createLogger`: returns {@link logger}. */
    readonly createLogger: ReturnType<typeof vi.fn>;
    readonly setSnippetSuggestSupport: ReturnType<typeof vi.fn>;
    /** Replaces the workspace folders and fires their change. */
    setFolders(folders: readonly string[]): void;
    /** The roots the tree watcher is subscribed to now. */
    watchedRoots(): string[];
    /** A change on disk that the tree watcher reports to the subscribers of `root`. */
    changeOnDisk(root: string, changes: readonly ITreeFileChange[]): void;
    /** Through the file service: the window's own write. */
    write(location: string, content: string): Promise<void>;
    /** Past the file service, as another program does; {@link changeOnDisk} tells the watcher. */
    writeOnDisk(location: string, content: string): Promise<void>;
    deleteOnDisk(location: string): Promise<void>;
    dispose(): void;
}

/**
 * A {@link SnippetsService} over an in-memory file system holding `files` (path → content; `null` — a folder), a
 * scripted tree watcher and a mutable workspace.
 */
export async function createSnippetsServiceFixture(
    languages: ILanguageService,
    options: { readonly folders?: readonly string[]; readonly files?: Readonly<Record<string, string | null>> } = {},
): Promise<ISnippetsServiceFixture> {
    const files = new FileService();
    const disk = new InMemoryFileSystemProvider();
    files.registerProvider("file", disk);
    const writeOnDisk = async (location: string, content: string): Promise<void> => {
        await disk.mkdir(Uri.file(nodePath.dirname(location)));
        await disk.writeFile(Uri.file(location), new TextEncoder().encode(content), { atomic: false });
    };
    for (const [location, content] of Object.entries(options.files ?? {})) {
        await (content === null ? disk.mkdir(Uri.file(location)) : writeOnDisk(location, content));
    }
    const subscriptions = new Set<{ root: string; onChanges: (changes: readonly ITreeFileChange[]) => void }>();
    const treeWatcher: ITreeFileWatcher = {
        watchTree: (root, _options, onChanges) => {
            const subscription = { root, onChanges };
            subscriptions.add(subscription);
            return toDisposable(() => subscriptions.delete(subscription));
        },
    };
    let folders = options.folders ?? [];
    const foldersChanged = new Emitter<void>();
    const workspace = {
        getWorkspace: () => ({
            id: null,
            folders: folders.map((folder, index) => ({
                uri: Uri.file(folder),
                name: nodePath.basename(folder),
                index,
            })),
        }),
        onDidChangeWorkspaceFolders: foldersChanged.event,
    } as unknown as IWorkspaceContextService;
    const logger = makeLogger();
    const createLogger = vi.fn(() => logger);
    const setSnippetSuggestSupport = vi.fn(() => Disposable.None);
    const service = new SnippetsService(
        languages,
        NULL_LANGUAGE_CONFIGURATION_SERVICE,
        {} as IEditorService,
        { setSnippetSuggestSupport } as unknown as CompletionService,
        files,
        treeWatcher,
        { currentProfile: { snippetsHome: SNIPPETS_HOME } as IUserDataProfile },
        workspace,
        { ...NULL_LOG_SERVICE, createLogger },
    );
    return {
        service,
        files,
        logger,
        createLogger,
        setSnippetSuggestSupport,
        setFolders: (next) => {
            folders = next;
            foldersChanged.fire();
        },
        watchedRoots: () => [...subscriptions].map((subscription) => subscription.root),
        changeOnDisk: (root, changes) => {
            for (const subscription of [...subscriptions])
                if (subscription.root === root) subscription.onChanges(changes);
        },
        write: async (location, content) => {
            await files.createFolder(Uri.file(nodePath.dirname(location)));
            await files.writeFile(Uri.file(location), new TextEncoder().encode(content));
        },
        writeOnDisk,
        deleteOnDisk: (location) => disk.delete(Uri.file(location), { recursive: true }),
        dispose: () => {
            service.dispose();
            foldersChanged.dispose();
            files.dispose();
        },
    };
}
