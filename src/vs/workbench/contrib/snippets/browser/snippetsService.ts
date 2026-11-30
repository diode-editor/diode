import * as nodePath from "node:path";

import { joinVirtualPath, validateVirtualPath } from "../../../../base/common/assets/assetBundleFormat.ts";
import { LatestRequest } from "../../../../base/common/cancellation.ts";
import {
    Disposable,
    DisposableStore,
    type IDisposable,
    MutableDisposable,
    toDisposable,
} from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import {
    type ILanguageConfigurationService,
    LanguageConfigurationServiceDIToken,
} from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { type ILanguageService, LanguageServiceDIToken } from "../../../../editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import {
    FileOperationResult,
    type IFileService,
    IFileServiceDIToken,
    isFileOperationError,
} from "../../../../platform/files/common/files.ts";
import type { ITreeFileWatcher } from "../../../../platform/files/common/iTreeFileWatcher.ts";
import { ITreeFileWatcherDIToken } from "../../../../platform/files/common/iTreeFileWatcherDIToken.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import type { ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { WORKSPACE_CONFIG_FOLDER_NAME } from "../../../../platform/workspace/common/workspaceConfigFolder.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import {
    type IUserDataProfileService,
    IUserDataProfileServiceDIToken,
} from "../../../services/userDataProfile/common/userDataProfile.ts";
import { type CompletionService, CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { SnippetCompletionProvider } from "./snippetCompletionProvider.ts";
import { type ExtensionFileReader, selectorChain, type Snippet, SnippetFile, SnippetSource } from "./snippetsFile.ts";

export type { ExtensionFileReader } from "./snippetsFile.ts";

export const SnippetsServiceDIToken = token<SnippetsService>("SnippetsService");

/** Upstream `snippetExt.toValidSnippet`: `null` — the entry is logged and skipped. */
function validContribution(
    extension: IExtension,
    entry: unknown,
    languages: ReadonlySet<string>,
    logger: ILogger,
): { readonly language: string | undefined; readonly location: string; readonly path: string } | null {
    const { language, path } = (entry ?? {}) as Record<string, unknown>;
    if (typeof path !== "string" || path.trim() === "") {
        logger.warn(
            `${extension.id}: expected string in \`contributes.snippets.path\`. Provided value: ${String(path)}`,
        );
        return null;
    }
    const hasLanguage = typeof language === "string" && language.trim() !== "";
    if (!hasLanguage && !path.endsWith(".code-snippets")) {
        logger.warn(
            `${extension.id}: when omitting the language, the value of \`contributes.snippets.path\` must be a \`.code-snippets\`-file. Provided value: ${path}`,
        );
        return null;
    }
    if (hasLanguage && !languages.has(language)) {
        logger.warn(
            `${extension.id}: unknown language in \`contributes.snippets.language\`. Provided value: ${language}`,
        );
        return null;
    }
    // The asset access takes no `..` segments: a path leaving the extension's folder is refused, as upstream does.
    const location = joinVirtualPath(extension.location, path);
    try {
        validateVirtualPath(location);
    } catch {
        logger.warn(
            `${extension.id}: expected \`contributes.snippets.path\` (${path}) to be inside the extension's folder`,
        );
        return null;
    }
    return { language: hasLanguage ? language : undefined, location, path: location.slice(extension.location.length) };
}

const DIRECT_CHILDREN = { recursive: false, excludes: [] } as const;

/**
 * Upstream `SnippetsService`: the snippets of extensions (`contributes.snippets`), of the user (the profile's
 * `snippets/`) and of the workspace (each folder's `.diode/*.code-snippets`), and their items in the suggest widget.
 * A file is read on the first request for a language it may serve. The extension set is fixed for the window, as all
 * contributions are: an installed, removed or disabled extension takes effect on Reload Window. The user and workspace
 * folders are listed again on every change in them: from the window itself (a save, a new or deleted file) or on disk
 * (the tree watcher); a changed file is read anew.
 */
export class SnippetsService extends Disposable {
    public static dependencies = [
        LanguageServiceDIToken,
        LanguageConfigurationServiceDIToken,
        EditorServiceDIToken,
        CompletionServiceDIToken,
        IFileServiceDIToken,
        ITreeFileWatcherDIToken,
        IUserDataProfileServiceDIToken,
        IWorkspaceContextServiceDIToken,
        ILogServiceDIToken,
    ] as const;

    private readonly files = new Map<string, SnippetFile>();
    /** Upstream `_pendingWork`: folder listings a request waits for. */
    // Stryker disable next-line ArrayDeclaration: equivalent, `Promise.all` takes a non-promise as already settled
    private readonly pendingWork: Promise<unknown>[] = [];
    private readonly logger: ILogger;
    private readonly workspaceFolders = this.register(new DisposableStore());

    public constructor(
        private readonly languages: ILanguageService,
        languageConfigurations: ILanguageConfigurationService,
        editors: IEditorService,
        completion: CompletionService,
        private readonly fileService: IFileService,
        private readonly treeWatcher: ITreeFileWatcher,
        profile: IUserDataProfileService,
        private readonly workspace: IWorkspaceContextService,
        logService: ILogService,
    ) {
        super();
        this.logger = logService.createLogger("snippets", { label: "Snippets" });
        this.register(
            completion.setSnippetSuggestSupport(new SnippetCompletionProvider(this, editors, languageConfigurations)),
        );
        this.initUserSnippets(profile.currentProfile.snippetsHome);
        this.register(
            workspace.onDidChangeWorkspaceFolders(() => {
                this.initWorkspaceSnippets();
            }),
        );
        this.initWorkspaceSnippets();
    }

    /** Upstream `getSnippetFiles`: the user and workspace files (Configure Snippets lists them). */
    public async getUserSnippetFiles(): Promise<SnippetFile[]> {
        await this.settled();
        return [...this.files.values()].filter((file) => file.snippetSource !== SnippetSource.Extension);
    }

    /** Upstream `_initUserSnippets`: the folder is created, as upstream does, so that it can be watched. */
    private initUserSnippets(folder: string): void {
        const bucket = this.register(new DisposableStore());
        this.pendingWork.push(
            this.fileService
                .createFolder(Uri.file(folder))
                .catch((err: unknown) => {
                    this.logger.error(`Failed to create the snippets folder '${folder}'`, err);
                })
                .then(() => {
                    this.initFolderSnippets(SnippetSource.User, folder, bucket);
                }),
        );
    }

    /** Upstream `_initWorkspaceSnippets`: the folders' snippet files, again on every change of the folders. */
    private initWorkspaceSnippets(): void {
        this.workspaceFolders.clear();
        for (const folder of this.workspace.getWorkspace().folders) {
            const snippetFolder = nodePath.join(folder.uri.fsPath, WORKSPACE_CONFIG_FOLDER_NAME);
            this.initFolderSnippets(SnippetSource.Workspace, snippetFolder, this.workspaceFolders);
        }
    }

    /**
     * Upstream `_initFolderSnippets`: lists the folder now and on every change in it (the listing is pending work);
     * a listing that a later one overtook is dropped. A folder that does not exist yet has no files until it appears.
     */
    private initFolderSnippets(source: SnippetSource, folder: string, bucket: DisposableStore): void {
        // The folder's files are those directly in it: no extension's file lives in a snippets folder.
        const forget = (): void => {
            for (const location of this.files.keys()) {
                if (nodePath.dirname(location) === folder) this.files.delete(location);
            }
        };
        const listing = bucket.add(new LatestRequest());
        const rescan = (): void => {
            const ticket = listing.start();
            const work = this.listFolder(folder).then((names) => {
                if (ticket.isStale()) return;
                // Stryker disable next-line CallExpression: equivalent, the listing applies synchronously after the check, so a later `start` cancelling this ticket changes nothing
                ticket.done();
                forget();
                for (const name of names) {
                    const file = this.folderFile(source, nodePath.join(folder, name));
                    if (file !== undefined) this.files.set(file.location, file);
                }
            });
            this.pendingWork.push(work);
        };
        // Another scheme's path that happens to fall in the folder costs one listing more.
        const affects = (uri: Uri | undefined): boolean =>
            uri !== undefined && (uri.fsPath === folder || uri.fsPath.startsWith(folder + nodePath.sep));
        bucket.add(
            this.fileService.onDidRunOperation((e) => {
                if (affects(e.resource) || affects(e.target)) rescan();
            }),
        );
        bucket.add(this.watchFolder(folder, rescan));
        bucket.add(toDisposable(forget));
        rescan();
    }

    /**
     * The folder's direct children on disk, while it exists; the parent tells when the folder itself appears or goes
     * (`git checkout`, `rm -rf`), and the watch on it is set up again. Not left to the tree watcher: chokidar on a
     * missing root reports the root appearing, but none of the changes in it after that, and a watch on a deleted
     * root is dead.
     */
    private watchFolder(folder: string, onChange: () => void): IDisposable {
        const inside = new MutableDisposable();
        let disposed = false;
        const arm = async (): Promise<void> => {
            const exists = await this.fileService.exists(Uri.file(folder));
            if (disposed) return;
            inside.value = exists ? this.treeWatcher.watchTree(folder, DIRECT_CHILDREN, onChange) : undefined;
        };
        const parent = this.treeWatcher.watchTree(nodePath.dirname(folder), DIRECT_CHILDREN, (changes) => {
            if (!changes.some((change) => change.path === folder)) return;
            onChange();
            void arm();
        });
        void arm();
        return toDisposable(() => {
            disposed = true;
            parent.dispose();
            inside.dispose();
        });
    }

    /** A missing folder has no children. */
    private async listFolder(folder: string): Promise<string[]> {
        try {
            return (await this.fileService.resolve(Uri.file(folder))).children.map((child) => child.name);
        } catch (err) {
            if (!isFileOperationError(err, FileOperationResult.NotFound)) {
                this.logger.error(`Failed snippets from folder '${folder}'`, err);
            }
            // Stryker disable next-line ArrayDeclaration: equivalent, a name that is neither `*.json` nor `*.code-snippets` is no snippets file
            return [];
        }
    }

    private readonly readFile = (location: string): Promise<string> =>
        this.fileService.readFile(Uri.file(location)).then((content) => new TextDecoder().decode(content.value));

    /** Upstream `_addSnippetFile`: a user `<language>.json` serves its language; `*.code-snippets` name theirs. */
    private folderFile(source: SnippetSource, location: string): SnippetFile | undefined {
        const name = nodePath.basename(location);
        if (source === SnippetSource.User && name.endsWith(".json")) {
            const language = name.slice(0, -".json".length);
            return new SnippetFile(source, location, name, [language], "User Snippet", this.readFile, this.logger);
        }
        if (!name.endsWith(".code-snippets")) return undefined;
        const label = source === SnippetSource.User ? "Global User Snippet" : "Workspace Snippet";
        return new SnippetFile(source, location, name, undefined, label, this.readFile, this.logger);
    }

    /** Upstream `_joinSnippets`, also for the work that the awaited work started. */
    private async settled(): Promise<void> {
        while (this.pendingWork.length > 0) await Promise.all(this.pendingWork.splice(0));
    }

    /**
     * Upstream `_initExtensionSnippets`. A file named by several entries is one file serving all their languages;
     * nothing is read here.
     */
    public registerExtensionSnippets(
        extensions: readonly IExtension[],
        read: ExtensionFileReader,
        logger: ILogger,
    ): void {
        const languages = new Set(this.languages.getRegisteredLanguageIds());
        const byLocation = new Map<string, { path: string; scopes: string[] | undefined; source: string }>();
        for (const extension of extensions) {
            const entries = extension.manifest.contributes?.snippets;
            if (entries === undefined) continue;
            if (!Array.isArray(entries)) {
                logger.warn(`${extension.id}: \`contributes.snippets\` must be an array`);
                continue;
            }
            for (const entry of entries as readonly unknown[]) {
                const valid = validContribution(extension, entry, languages, logger);
                if (valid === null) continue;
                const known = byLocation.get(valid.location);
                if (known === undefined) {
                    byLocation.set(valid.location, {
                        path: valid.path,
                        scopes: valid.language === undefined ? undefined : [valid.language],
                        source: extension.manifest.displayName ?? extension.manifest.name,
                    });
                    continue;
                }
                // Stryker disable next-line ConditionalExpression: equivalent — an undefined scope never equals a language id
                if (valid.language !== undefined) known.scopes?.push(valid.language);
            }
        }
        for (const [location, { path, scopes, source }] of byLocation) {
            this.files.set(
                location,
                new SnippetFile(SnippetSource.Extension, location, path, scopes, source, read, logger),
            );
        }
    }

    /**
     * Upstream `getSnippets` + `_filterAndSortSnippets` without the usage recency and the disabled snippets (no UI for
     * either yet): the snippets for `languageId` (every file's without one) that the file at `path` includes (any file
     * without one) — user, then workspace, then extension ones, each by source, then name; those without a prefix only
     * with `includeNoPrefixSnippets`; with `fileTemplateSnippets`, only the file templates or only the others.
     */
    public async getSnippets(
        languageId: string | undefined,
        path: string | undefined,
        options: { readonly includeNoPrefixSnippets?: boolean; readonly fileTemplateSnippets?: boolean } = {},
    ): Promise<Snippet[]> {
        await this.settled();
        const files = languageId === undefined ? [...this.files.values()] : this.filesFor(languageId);
        await Promise.all(files.map((file) => file.load()));
        const all = languageId === undefined ? files.flatMap((file) => file.data) : selectFrom(files, languageId);
        return filterAndSort(all, path, options);
    }

    /**
     * Upstream `getSnippetsSync`: what the files read so far hold; the rest start loading and count on a later call.
     * For tab completion, which decides on every caret move.
     */
    public getSnippetsSync(languageId: string, path: string): Snippet[] {
        const files = this.filesFor(languageId);
        for (const file of files) void file.load();
        return filterAndSort(selectFrom(files, languageId), path, {});
    }

    private filesFor(languageId: string): SnippetFile[] {
        const selectors = selectorChain(languageId);
        return [...this.files.values()].filter(
            (file) => file.defaultScopes === undefined || file.defaultScopes.some((scope) => selectors.includes(scope)),
        );
    }
}

function selectFrom(files: readonly SnippetFile[], languageId: string): Snippet[] {
    const result: Snippet[] = [];
    for (const file of files) file.select(languageId, result);
    return result;
}

function filterAndSort(
    snippets: readonly Snippet[],
    path: string | undefined,
    options: { readonly includeNoPrefixSnippets?: boolean; readonly fileTemplateSnippets?: boolean },
): Snippet[] {
    const { includeNoPrefixSnippets = false, fileTemplateSnippets } = options;
    return snippets
        .filter(
            (snippet) =>
                (includeNoPrefixSnippets || snippet.prefix !== "") &&
                (fileTemplateSnippets === undefined || fileTemplateSnippets === snippet.isFileTemplate) &&
                (path === undefined || snippet.isFileIncluded(path)),
        )
        .sort((a, b) => a.snippetSource - b.snippetSource || compare(a.source, b.source) || compare(a.name, b.name));
}

export function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
