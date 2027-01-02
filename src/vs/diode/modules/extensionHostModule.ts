import * as path from "node:path";

import { Uri } from "../../base/common/uri.ts";
import { LanguageConfigurationServiceDIToken } from "../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../editor/common/languages/iLanguageService.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../editor/common/services/languageFeatures.ts";
import { MenuRegistryDIToken } from "../../platform/actions/common/menuRegistry.ts";
import { MenuServiceDIToken } from "../../platform/actions/common/menuService.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
import type { ConfigurationRegistry } from "../../platform/configuration/common/configurationRegistry.ts";
import { ConfigurationRegistryDIToken } from "../../platform/configuration/common/configurationRegistryDIToken.ts";
import type { IConfigurationService } from "../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuServiceDIToken } from "../../platform/contextview/browser/contextMenuService.ts";
import { IEnvironmentServiceDIToken } from "../../platform/environment/common/environment.ts";
import { extensionKey } from "../../platform/extensions/common/extensionDependencies.ts";
import type { IExtension } from "../../platform/extensions/common/iExtension.ts";
import { IFileServiceDIToken } from "../../platform/files/common/files.ts";
import { ITreeFileWatcherDIToken } from "../../platform/files/common/iTreeFileWatcherDIToken.ts";
import type { ContainerModule } from "../../platform/instantiation/common/diContainer.ts";
import { LabelServiceDIToken } from "../../platform/label/common/label.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { LogLevel } from "../../platform/log/common/logLevel.ts";
import { type IMarkerData, MarkerSeverity } from "../../platform/markers/common/iMarker.ts";
import { MarkerServiceDIToken } from "../../platform/markers/common/markerService.ts";
import {
    type IIndeterminateProgressService,
    ProgressServiceDIToken,
} from "../../platform/progress/common/progressService.ts";
import { StateServiceDIToken } from "../../platform/state/common/iStateService.ts";
import { ProductIconServiceDIToken } from "../../platform/theme/common/productIconService.ts";
import { URLServiceDIToken } from "../../platform/url/common/url.ts";
import type { IWorkspaceContextService } from "../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { AuthenticationUiAdapter } from "../../workbench/api/browser/authenticationUiAdapter.ts";
import { CommandServiceAdapter } from "../../workbench/api/browser/commandServiceAdapter.ts";
import { bindDocumentSync, openDocumentSyncSources } from "../../workbench/api/browser/documentSyncAdapter.ts";
import { EditorDecorationsServiceAdapter } from "../../workbench/api/browser/editorDecorationsServiceAdapter.ts";
import { EditorLayoutServiceAdapter } from "../../workbench/api/browser/editorLayoutServiceAdapter.ts";
import { EditorOptionsServiceAdapter } from "../../workbench/api/browser/editorOptionsServiceAdapter.ts";
import { ExtensionLanguageStatusAdapter } from "../../workbench/api/browser/extensionLanguageStatusAdapter.ts";
import { ExtensionOutputAdapter } from "../../workbench/api/browser/extensionOutputAdapter.ts";
import { ExtensionProgressAdapter } from "../../workbench/api/browser/extensionProgressAdapter.ts";
import { ExtensionStatusBarAdapter } from "../../workbench/api/browser/extensionStatusBarAdapter.ts";
import { ExtensionTreeViewsAdapter } from "../../workbench/api/browser/extensionTreeViewsAdapter.ts";
import { ExtensionViewProgressAdapter } from "../../workbench/api/browser/extensionViewProgressAdapter.ts";
import { ExtensionViewWelcomesDIToken } from "../../workbench/api/browser/extensionViewWelcomes.ts";
import { FileDialogExtensionAdapter } from "../../workbench/api/browser/fileDialogExtensionAdapter.ts";
import { FileOperationParticipantAdapter } from "../../workbench/api/browser/fileOperationParticipantAdapter.ts";
import { FileSystemProviderAdapter } from "../../workbench/api/browser/fileSystemProviderAdapter.ts";
import { FileWatcherAdapter } from "../../workbench/api/browser/fileWatcherAdapter.ts";
import { LanguageFeaturesAdapter } from "../../workbench/api/browser/languageFeaturesAdapter.ts";
import { MainThreadAuthentication } from "../../workbench/api/browser/mainThreadAuthentication.ts";
import { NotificationExtensionAdapter } from "../../workbench/api/browser/notificationExtensionAdapter.ts";
import { ProgressStatusBarAdapter } from "../../workbench/api/browser/progressStatusBarAdapter.ts";
import { QuickInputExtensionAdapter } from "../../workbench/api/browser/quickInputExtensionAdapter.ts";
import { ThemeColorResolverAdapter } from "../../workbench/api/browser/themeColorResolverAdapter.ts";
import { bindViewActivation } from "../../workbench/api/browser/viewsExtensionPoint.ts";
import { WorkspaceFoldersExtensionAdapter } from "../../workbench/api/browser/workspaceFoldersExtensionAdapter.ts";
import type { WireMarker } from "../../workbench/api/common/wireTypes.ts";
import { WATCHER_INCLUDE_SETTING, watcherIncludesUnder } from "../../workbench/api/node/watcherIncludes.ts";
import { QuickInputServiceDIToken } from "../../workbench/browser/parts/quickinput/quickInputService.ts";
import { ViewsServiceDIToken } from "../../workbench/browser/parts/views/viewsService.ts";
import { excludeReaderFor, watcherExcludeGlobs } from "../../workbench/common/configuration/excludeSettings.ts";
import {
    type WorkspaceEditService,
    WorkspaceEditServiceDIToken,
} from "../../workbench/contrib/bulkEdit/browser/workspaceEditService.ts";
import {
    DebugExtensionActivatorDIToken,
    DebugServiceDIToken,
} from "../../workbench/contrib/debug/browser/debugService.ts";
import {
    bindExtensionDebuggers,
    ExtensionDebugAdapter,
} from "../../workbench/contrib/debug/browser/extensionDebugAdapter.ts";
import { SCM_CHANGES_VIEW_ID } from "../../workbench/contrib/scm/common/scmViews.ts";
import {
    bindExtensionTasks,
    ExtensionTaskAdapter,
} from "../../workbench/contrib/tasks/browser/extensionTaskAdapter.ts";
import { TaskServiceDIToken } from "../../workbench/contrib/tasks/browser/taskService.ts";
import { ExtensionTerminalAdapter } from "../../workbench/contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TerminalEditorServiceDIToken } from "../../workbench/contrib/terminal/browser/terminalEditorService.ts";
import {
    bindExtensionTerminalProfiles,
    TerminalProfileServiceDIToken,
} from "../../workbench/contrib/terminal/browser/terminalProfileService.ts";
import { TerminalServiceDIToken } from "../../workbench/contrib/terminal/browser/terminalService.ts";
import { DefaultShellResolverDIToken } from "../../workbench/contrib/terminal/common/defaultShell.ts";
import { EnvironmentVariableServiceDIToken } from "../../workbench/contrib/terminal/common/environmentVariableService.ts";
import { ExtensionPtySessionFactoryDIToken } from "../../workbench/contrib/terminal/common/terminalSessionFactory.ts";
import { TerminalLinkProviderServiceDIToken } from "../../workbench/contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";
import { ExtensionTestingAdapter } from "../../workbench/contrib/testing/browser/extensionTestingAdapter.ts";
import { TestProfileServiceDIToken } from "../../workbench/contrib/testing/common/testProfileService.ts";
import { TestResultServiceDIToken } from "../../workbench/contrib/testing/common/testResultService.ts";
import { TestServiceDIToken } from "../../workbench/contrib/testing/common/testService.ts";
import { AuthenticationAccessServiceDIToken } from "../../workbench/services/authentication/common/authenticationAccessService.ts";
import { AuthenticationRequestsServiceDIToken } from "../../workbench/services/authentication/common/authenticationRequestsService.ts";
import {
    AuthenticationServiceDIToken,
    bindExtensionAuthentication,
} from "../../workbench/services/authentication/common/authenticationService.ts";
import { AuthenticationUsageServiceDIToken } from "../../workbench/services/authentication/common/authenticationUsageService.ts";
import { ConfigurationResolverServiceDIToken } from "../../workbench/services/configurationResolver/browser/configurationResolverService.ts";
import { DecorationsServiceDIToken } from "../../workbench/services/decorations/common/decorations.ts";
import { DialogServiceDIToken } from "../../workbench/services/dialogs/browser/dialogService.ts";
import { FileDialogServiceDIToken } from "../../workbench/services/dialogs/browser/fileDialogService.ts";
import {
    EditorGroupsServiceDIToken,
    type IEditorGroupsService,
} from "../../workbench/services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken, type IEditorService } from "../../workbench/services/editor/common/editorService.ts";
import {
    ExtensionHostStopperDIToken,
    ExtensionServiceDIToken,
} from "../../workbench/services/extensions/common/extensions.ts";
import {
    CONFIRMED_URI_HANDLER_EXTENSION_IDS_SETTING,
    ExtensionUrlHandler,
    installedExtensionDisplayName,
} from "../../workbench/services/extensions/common/extensionUrlHandler.ts";
import {
    ExtensionHost,
    ExtensionHostDIToken,
    type IExtensionHostConfigProvider,
    type IWorkspaceFolderInfo,
} from "../../workbench/services/extensions/node/extensionHost.ts";
import type { IExtensionRegistrationEnv } from "../../workbench/services/extensions/node/extensionRegistration.ts";
import { createFileExtensionSecretStore } from "../../workbench/services/extensions/node/extensionSecretsStore.ts";
import { ExtensionService } from "../../workbench/services/extensions/node/extensionService.ts";
import { createExtensionStateStore } from "../../workbench/services/extensions/node/extensionStateStore.ts";
import {
    extensionStorageHomes,
    type IExtensionStorageHomes,
} from "../../workbench/services/extensions/node/extensionStoragePaths.ts";
import { resolveFirstSessionDate } from "../../workbench/services/extensions/node/firstSessionDateState.ts";
import { loadAppRoot } from "../../workbench/services/extensions/node/loadAppRoot.ts";
import { resolveMachineId } from "../../workbench/services/extensions/node/machineIdState.ts";
import { createRipgrepWorkspaceScanner } from "../../workbench/services/extensions/node/workspaceContainsActivation.ts";
import { ExternalOpenerDIToken } from "../../workbench/services/externalOpener/common/iExternalOpener.ts";
import { HostServiceDIToken } from "../../workbench/services/host/browser/hostService.ts";
import { ManagedHoverServiceDIToken } from "../../workbench/services/hover/browser/managedHoverService.ts";
import { LanguageStatusServiceDIToken } from "../../workbench/services/languageStatus/common/languageStatusService.ts";
import { LifecycleServiceDIToken } from "../../workbench/services/lifecycle/browser/lifecycleService.ts";
import { NotificationServiceDIToken } from "../../workbench/services/notification/browser/notificationService.ts";
import { OutputChannelRegistryDIToken } from "../../workbench/services/output/common/output.ts";
import { OutputServiceDIToken } from "../../workbench/services/output/common/outputService.ts";
import { FileSearchServiceDIToken } from "../../workbench/services/search/common/fileSearch.ts";
import { StatusBarServiceDIToken } from "../../workbench/services/statusbar/common/statusBarService.ts";
import { ThemeServiceDIToken } from "../../workbench/services/themes/common/themeTokens.ts";
import { UserActivityServiceDIToken } from "../../workbench/services/userActivity/common/userActivityService.ts";
import { WorkspaceEditingServiceDIToken } from "../../workbench/services/workspaces/browser/workspaceEditingService.ts";

/** `vscode.DiagnosticSeverity` (0=Error…3=Hint) → `MarkerSeverity`. */
function toMarkerSeverity(severity: number): MarkerSeverity {
    switch (severity) {
        case 1:
            return MarkerSeverity.Warning;
        case 2:
            return MarkerSeverity.Info;
        case 3:
            return MarkerSeverity.Hint;
        default:
            return MarkerSeverity.Error;
    }
}

/**
 * Lazy, per call: the folder is set after binding. An empty window yields an empty list, not
 * `process.cwd()` — otherwise git and others would crawl whatever directory diode was launched from.
 */
export function workspaceFoldersProvider(
    workspaceContext: IWorkspaceContextService,
): () => readonly IWorkspaceFolderInfo[] {
    return () =>
        workspaceContext
            .getWorkspace()
            .folders.map((folder) => ({ uri: folder.uri.toString(), name: folder.name, index: folder.index }));
}

/** Upstream `ExtHostWorkspace.workspaceFile`: the file of an untitled workspace is the editor's own, extensions get `untitled:<id>`. */
export function workspaceFileProvider(workspaceContext: IWorkspaceContextService): () => string | undefined {
    return () => {
        const { configuration, isUntitled } = workspaceContext.getWorkspace();
        return configuration
            ?.with(
                isUntitled === true
                    ? { scheme: "untitled", authority: "", path: path.basename(path.dirname(configuration.fsPath)) }
                    : {},
            )
            .toString();
    };
}

export function extensionHostConfigProvider(
    configService: IConfigurationService,
    configurationRegistry: ConfigurationRegistry,
    workspaceContext: IWorkspaceContextService,
    userRoamingDataHome?: string,
): IExtensionHostConfigProvider {
    return configProviderOver(
        configService,
        configurationRegistry,
        workspaceFoldersProvider(workspaceContext),
        workspaceFileProvider(workspaceContext),
        userRoamingDataHome,
    );
}

/** Shared with `ExtensionTestHarness`, which has folders without a workspace context. */
export function configProviderOver(
    configService: IConfigurationService,
    configurationRegistry: ConfigurationRegistry,
    getWorkspaceFolders: () => readonly IWorkspaceFolderInfo[],
    getWorkspaceFile: () => string | undefined,
    userRoamingDataHome?: string,
): IExtensionHostConfigProvider {
    return {
        getSnapshot: () => configService.getConfigurationData(),
        getWorkspaceFolders,
        getWorkspaceFile,
        userRoamingDataHome,
        onDidChange: (cb) =>
            configService.onDidChangeConfiguration((event) => {
                // Upstream's event counts the `[lang]` sections among its keys.
                cb([...event.affectedKeys, ...event.overrideIdentifiers.map((identifier) => `[${identifier}]`)]);
            }),
        updateValue: (key, value, target, resource) => configService.updateValue(key, value, target, resource),
        getConfigurationScopes: () => configurationRegistry.getConfigurationScopes(),
    };
}

/** Shared with `ExtensionTestHarness`: its host tests exercise this very wiring. */
export function bindExtensionHostToEditors(
    host: ExtensionHost,
    group: IEditorService,
    editorGroups: IEditorGroupsService,
    languageFeatures: ILanguageFeaturesService,
    extensionDisplayName?: (extensionId: string) => string | undefined,
): void {
    new LanguageFeaturesAdapter(host, languageFeatures, extensionDisplayName);
    group.saveParticipant = (snapshot) => host.willSaveTextDocument(snapshot);
    group.onEditorSaved((meta) => {
        host.didSaveTextDocument(meta);
    });
    bindDocumentSync(group, editorGroups, host);
    group.virtualDocumentSource = {
        canProvide: (scheme) => host.hasTextContentProvider(scheme),
        provide: (uri) => host.provideTextDocumentContent(uri),
    };
    host.onDidChangeTextContent((uri) => {
        group.refreshVirtualDocument(uri);
    });
}

/** Shared with `ExtensionTestHarness`: its host tests exercise this very wiring. */
export function bindFileOperationParticipant(
    host: ExtensionHost,
    workspaceEdits: WorkspaceEditService,
    config: IConfigurationService,
    progress: IIndeterminateProgressService,
): void {
    workspaceEdits.fileOperationParticipant = new FileOperationParticipantAdapter(
        host.fileOperations,
        config,
        progress,
    );
}

export interface IExtensionHostModuleContext {
    /** User extensions first, then built-in ones. */
    readonly extensions: readonly IExtension[];
    readonly registration: IExtensionRegistrationEnv;
}

export const extensionHostModule: ContainerModule<IExtensionHostModuleContext> = (container, ctx) => {
    let terminalAdapter: ExtensionTerminalAdapter | undefined;
    // Stryker disable ArrowFunction,AssignmentOperator: production module wiring (one bridge shared by the host and tasks); end-to-end — e2e scenarios extension-terminal and extension-tasks
    const terminals = (): ExtensionTerminalAdapter =>
        (terminalAdapter ??= new ExtensionTerminalAdapter(
            container.get(TerminalServiceDIToken),
            container.get(ViewsServiceDIToken),
            container.get(ExtensionPtySessionFactoryDIToken),
            container.get(TerminalEditorServiceDIToken),
            container.get(IConfigurationServiceDIToken),
        ));
    // Stryker restore ArrowFunction,AssignmentOperator
    container.bind(ExtensionHostDIToken, () => {
        const environment = container.get(IEnvironmentServiceDIToken);
        const group = container.get(EditorServiceDIToken);
        const adapter = new EditorOptionsServiceAdapter(
            group,
            container.get(EditorGroupsServiceDIToken),
            container.get(WorkspaceEditServiceDIToken),
            // Stryker disable next-line ObjectLiteral: production module wiring — the variables are covered by EditorOptionsServiceAdapter unit tests and the harness; end-to-end — e2e scenario extension-insert-snippet
            {
                clipboard: container.get(ClipboardDIToken),
                languageConfigurations: container.get(LanguageConfigurationServiceDIToken),
                workspace: container.get(IWorkspaceContextServiceDIToken),
            },
        );
        const commandAdapter = new CommandServiceAdapter(container.get(CommandRegistryDIToken));
        const logService = container.get(ILogServiceDIToken);
        // Upstream writes it at startup, once per install; the host is built at startup too.
        const firstSessionDate = resolveFirstSessionDate(container.get(StateServiceDIToken));
        // Stryker disable StringLiteral,ObjectLiteral: channel names and labels are captions in the Output picker and do not affect logging behavior
        const logger = logService.createLogger("extensions.host", { label: "Extension Host" });
        const rpcLogger = logService.createLogger("extensions.host.rpc", { label: "Extension Host (RPC)" });
        const stdoutLogger = logService.createLogger("extensions.host.stdout", { label: "Extension Host (stdout)" });
        const stderrLogger = logService.createLogger("extensions.host.stderr", { label: "Extension Host (stderr)" });
        // Stryker restore StringLiteral,ObjectLiteral
        // A disabled channel closes the child's stream instead of draining it (and keeps it out of the TUI frame).
        const wantStdio = (lg: typeof stdoutLogger): typeof stdoutLogger | undefined =>
            lg.isEnabled(LogLevel.Info) ? lg : undefined;

        const configService = container.get(IConfigurationServiceDIToken);
        const workspaceContext = container.get(IWorkspaceContextServiceDIToken);
        const configuration = extensionHostConfigProvider(
            configService,
            container.get(ConfigurationRegistryDIToken),
            workspaceContext,
            environment.userRoamingDataHome,
        );

        const markerService = container.get(MarkerServiceDIToken);
        const diagnosticsSink = (owner: string, resource: string, markers: readonly WireMarker[]): void => {
            const data: IMarkerData[] = markers.map((m) => ({
                severity: toMarkerSeverity(m.severity),
                range: m.range,
                message: m.message,
                ...(m.code !== undefined ? { code: m.code } : {}),
                ...(m.source !== undefined ? { source: m.source } : {}),
            }));
            markerService.changeOne(owner, resource, data);
        };

        const editorDecorations = new EditorDecorationsServiceAdapter(group);
        const fileDecorations = container.get(DecorationsServiceDIToken);
        const themeColorResolver = new ThemeColorResolverAdapter(container.get(ThemeServiceDIToken));
        const fileService = container.get(IFileServiceDIToken);
        const icons = container.get(ProductIconServiceDIToken);

        const editorLayout = new EditorLayoutServiceAdapter(
            group,
            container.get(EditorGroupsServiceDIToken),
            container.get(LanguageServiceDIToken),
        );

        // Stryker disable ArrowFunction,ObjectLiteral: production module wiring; the decisions live in `watcherExcludeGlobs`/`watcherIncludesUnder` and `FileWatcherAdapter`, covered by unit tests; end-to-end — live run on a Bazel workspace
        const fileWatcher = new FileWatcherAdapter(
            container.get(ITreeFileWatcherDIToken),
            (base) => watcherExcludeGlobs(excludeReaderFor(configService, Uri.file(base))),
            (base) =>
                watcherIncludesUnder(
                    base,
                    workspaceContext.getWorkspace().folders.map(({ uri }) => uri.fsPath),
                    (folder) => configService.get(WATCHER_INCLUDE_SETTING, { resource: Uri.file(folder) }),
                ),
        );
        // Stryker restore ArrowFunction,ObjectLiteral

        // Lazy, like `getWorkspaceFolders`: `storageUri` depends on a folder that is set after the host is created.
        // Stryker disable next-line ArrowFunction: production module wiring; the choice of roots lives in `extensionStorageHomes`, covered by unit tests; end-to-end — e2e scenario extension-storage
        const storageHomes = (): IExtensionStorageHomes =>
            extensionStorageHomes(environment, workspaceContext.getWorkspace().id);

        // Secret values themselves are never logged anywhere.
        // Stryker disable BlockStatement,CallExpression: production module wiring (like `storageHomes` above) — the storage decision lives in `extensionSecretsStore`, covered by unit tests; end-to-end — e2e scenario extension-secrets
        const secrets = createFileExtensionSecretStore(environment.secretsFile, (message, err) => {
            logger.error(message, err);
        });
        // Stryker restore BlockStatement,CallExpression
        const extensionState = createExtensionStateStore(container.get(StateServiceDIToken));
        // Stryker disable ObjectLiteral,ArrowFunction,StringLiteral: production module wiring — the decisions live in MainThreadAuthentication/AuthenticationUiAdapter, covered by unit tests; end-to-end — e2e scenario authentication-sign-in
        const authenticationSink = new MainThreadAuthentication({
            service: container.get(AuthenticationServiceDIToken),
            access: container.get(AuthenticationAccessServiceDIToken),
            usage: container.get(AuthenticationUsageServiceDIToken),
            requests: container.get(AuthenticationRequestsServiceDIToken),
            ui: new AuthenticationUiAdapter(
                container.get(NotificationServiceDIToken),
                container.get(QuickInputServiceDIToken),
                container.get(ExternalOpenerDIToken),
            ),
            extensionDisplayName: (id) => installedExtensionDisplayName(ctx.extensions, id),
            logger: logService.createLogger("extensions"),
        });
        // Stryker restore ObjectLiteral,ArrowFunction,StringLiteral

        const host = new ExtensionHost(adapter, commandAdapter, {
            logger,
            rpcLogger,
            stdoutLogger: wantStdio(stdoutLogger),
            stderrLogger: wantStdio(stderrLogger),
            configuration,
            editorDecorations,
            fileDecorations,
            themeColorResolver,
            // Stryker disable next-line ObjectLiteral: production module wiring — the decisions live in HostService/UserActivityService/WindowStateCustomer, covered by unit tests and the harness; end-to-end — e2e editorconfig-stock and the editorconfig-window-focus scenario
            windowState: {
                host: container.get(HostServiceDIToken),
                userActivity: container.get(UserActivityServiceDIToken),
            },
            // Stryker disable next-line ArrowFunction: production module wiring — the icon decisions live in DecorationsCustomer and gutterIconGlyph, covered by unit tests; end-to-end — the gutter-icons scenario
            gutterIconReader: async (resource) => (await fileService.readFile(resource)).value,
            icons,
            // Stryker disable next-line ArrowFunction: production module wiring — the seed is covered by DocumentsCustomer unit tests and the handshake seed test; end-to-end — the stock LanguageServers suites (vscode-languageclient reads `workspace.textDocuments` on start)
            openDocumentsProvider: () => openDocumentSyncSources(group),
            editorLayout,
            fileWatcher,
            storageHomes,
            secrets,
            extensionState,
            authenticationSink,
            // The same `files.exclude`/`search.exclude`/ignore files as Quick Open.
            // Stryker disable next-line ArrowFunction: production module wiring — the folder's settings are covered by unit tests of `createRipgrepWorkspaceScanner` and `ConfigurationService`
            workspaceScanner: createRipgrepWorkspaceScanner((folder) =>
                excludeReaderFor(configService, Uri.file(folder)),
            ),
            diagnosticsSink,
            markers: markerService,
            languageConfigurations: container.get(LanguageConfigurationServiceDIToken),
            progressSink: new ExtensionProgressAdapter(
                new ProgressStatusBarAdapter(container.get(StatusBarServiceDIToken), undefined, icons),
                container.get(NotificationServiceDIToken),
                new ExtensionViewProgressAdapter(
                    container.get(ViewsServiceDIToken),
                    container.get(ProgressServiceDIToken),
                    logger,
                    SCM_CHANGES_VIEW_ID,
                ),
                container.get(UserActivityServiceDIToken),
            ),
            statusBarItemSink: new ExtensionStatusBarAdapter(
                container.get(StatusBarServiceDIToken),
                commandAdapter,
                logger,
                icons,
                themeColorResolver,
            ),
            languageStatusSink: new ExtensionLanguageStatusAdapter(
                container.get(LanguageStatusServiceDIToken),
                // Stryker disable next-line ArrowFunction: production module wiring — the decision lives in `ExtensionLanguageStatusAdapter`/`installedExtensionDisplayName`, covered by unit tests
                (id) => installedExtensionDisplayName(ctx.extensions, id),
            ),
            quickInputSink: new QuickInputExtensionAdapter(
                container.get(QuickInputServiceDIToken),
                icons,
                themeColorResolver,
            ),
            notificationSink: new NotificationExtensionAdapter(container.get(NotificationServiceDIToken)),
            fileDialogSink: new FileDialogExtensionAdapter(container.get(FileDialogServiceDIToken)),
            // The service is resolved on request: it stops extension hosts itself.
            // Stryker disable ArrowFunction: production module wiring — the decision lives in WorkspaceFoldersExtensionAdapter, covered by unit tests; end-to-end — the update-workspace-folders e2e scenario
            workspaceFoldersSink: new WorkspaceFoldersExtensionAdapter(
                () => container.get(WorkspaceEditingServiceDIToken),
                container.get(StatusBarServiceDIToken),
                container.get(NotificationServiceDIToken),
                (id) => installedExtensionDisplayName(ctx.extensions, id),
            ),
            // Stryker restore ArrowFunction
            clipboard: container.get(ClipboardDIToken),
            externalOpener: container.get(ExternalOpenerDIToken),
            // Stryker disable ObjectLiteral,ArrowFunction: production module wiring (like `storageHomes`/`secrets` above) — the decision lives in `resolveMachineId`/`resolveFirstSessionDate`/`EnvCustomer`, covered by unit tests; end-to-end — e2e scenario status-bar-message
            environment: {
                machineId: () => resolveMachineId(container.get(StateServiceDIToken)),
                defaultShell: container.get(DefaultShellResolverDIToken),
                appRoot: loadAppRoot,
                logLevels: logService,
                firstSessionDate: () => firstSessionDate,
            },
            // Stryker restore ObjectLiteral,ArrowFunction
            outputSink: new ExtensionOutputAdapter(
                container.get(OutputChannelRegistryDIToken),
                logService,
                container.get(OutputServiceDIToken),
                container.get(ViewsServiceDIToken),
                icons,
            ),
            terminalSink: terminals(),
            terminalProfileSink: container.get(TerminalProfileServiceDIToken),
            terminalLinkSink: container.get(TerminalLinkProviderServiceDIToken),
            environmentVariableCollections: container.get(EnvironmentVariableServiceDIToken),
            // Stryker disable ObjectLiteral,ArrowFunction,BlockStatement,StringLiteral,BooleanLiteral,ArrayDeclaration,CallExpression: production module wiring — the decisions live in ExtensionTreeViewsAdapter/ExtensionTreeView, covered by unit tests; end-to-end — e2e scenario extension-tree-view
            treeViewsSink: new ExtensionTreeViewsAdapter({
                views: container.get(ViewsServiceDIToken),
                welcomes: container.get(ExtensionViewWelcomesDIToken),
                commands: container.get(CommandRegistryDIToken),
                menus: container.get(MenuRegistryDIToken),
                menuService: container.get(MenuServiceDIToken),
                contextMenu: container.get(ContextMenuServiceDIToken),
                contextKeys: container.get(ContextKeyServiceDIToken),
                configuration: configService,
                workspace: workspaceContext,
                colors: themeColorResolver,
                labels: container.get(LabelServiceDIToken),
                decorations: fileDecorations,
                icons,
                hover: container.get(ManagedHoverServiceDIToken),
                notifyError: (message) => {
                    container
                        .get(NotificationServiceDIToken)
                        .show({ severity: "error", message, modal: false, items: [] });
                },
                logger: logService.createLogger("extensions"),
            }),
            // Stryker restore ObjectLiteral,ArrowFunction,BlockStatement,StringLiteral,BooleanLiteral,ArrayDeclaration,CallExpression
            testingSink: new ExtensionTestingAdapter(
                container.get(TestServiceDIToken),
                container.get(TestProfileServiceDIToken),
                container.get(TestResultServiceDIToken),
            ),
            // Looked up when an extension calls: the debug service is built after the host (its activation port is the
            // extension service).
            // Stryker disable next-line ArrowFunction: production module wiring; the adapter is covered by its unit tests and the extension host debug test, end to end by the debug-provider e2e scenario
            debugSink: new ExtensionDebugAdapter(() => container.get(DebugServiceDIToken)),
            taskSink: new ExtensionTaskAdapter(
                container.get(TaskServiceDIToken),
                workspaceContext,
                // Stryker disable next-line StringLiteral,ObjectLiteral: the task log channel name and label are wiring; the "Tasks" channel shows up in the tasks e2e scenario
                logService.createLogger("tasks", { label: "Tasks" }),
            ),
        });

        new FileSystemProviderAdapter(host, container.get(IFileServiceDIToken));
        // Like upstream `$enableExtensionHostSearch`: Quick Open's file index lives in the subprocess (#1179).
        // Stryker disable next-line CallExpression: production module wiring; end to end — e2e quick open scenarios
        container.get(FileSearchServiceDIToken).registerProvider(host.fileSearch);

        bindExtensionHostToEditors(
            host,
            group,
            container.get(EditorGroupsServiceDIToken),
            container.get(LanguageFeaturesServiceDIToken),
            // Stryker disable next-line ArrowFunction: production module wiring — the decision lives in `LanguageFeaturesAdapter`/`installedExtensionDisplayName`, covered by unit tests
            (id) => installedExtensionDisplayName(ctx.extensions, id),
        );

        // Whatever outlives the shared timeout gets a signal in the sync phase: a reload then
        // blocks the event loop, and the subprocess would be orphaned.
        const lifecycle = container.get(LifecycleServiceDIToken);
        lifecycle.onWillShutdown((event) => {
            event.join(host.shutdown());
        });
        lifecycle.onShutdownSync(() => {
            host.disposeNow();
        });

        bindFileOperationParticipant(
            host,
            container.get(WorkspaceEditServiceDIToken),
            configService,
            container.get(ProgressServiceDIToken),
        );
        return host;
    });

    // `onDebug` and the other debug activation events reach the extensions.
    container.bind(DebugExtensionActivatorDIToken, () => container.get(ExtensionServiceDIToken));
    // Looked up when used: the workbench is built before the extension service.
    container.bind(ExtensionHostStopperDIToken, () => ({
        stopExtensionHosts: () => container.get(ExtensionServiceDIToken).stopExtensionHosts(),
    }));
    container.bind(ExtensionServiceDIToken, () => {
        const logService = container.get(ILogServiceDIToken);
        const logger = logService.createLogger("extensions");
        const service = new ExtensionService(
            container.get(ExtensionHostDIToken),
            ctx.extensions,
            ctx.registration,
            logger,
        );

        // For any model, not just the active editor — like vscode's `requestRichLanguageFeatures`.
        // Events before extensions are registered are buffered by the service and replayed right after `*`.
        container.get(LanguageServiceDIToken).onDidRequestLanguageFeatures((languageId) => {
            void service.activateByEvent(`onLanguage:${languageId}`);
            void service.activateByEvent("onLanguage");
        });
        // Upstream `AbstractExtensionService`: the first use of a scheme starts the extensions waiting for it (gitblame
        // on `onFileSystem:file`), and an operation on a scheme without a provider waits for them.
        const files = container.get(IFileServiceDIToken);
        // Stryker disable ArrowFunction,BlockStatement,CallExpression,StringLiteral: production module wiring — the producer is covered by the FileService unit tests, end to end by the extensionHost.fileSystemActivation tests (the harness wires it the same way) and the extension-file-system-tab e2e scenario
        files.onWillActivateFileSystemProvider((e) => {
            e.join(service.activateByEvent(`onFileSystem:${e.scheme}`));
        });
        // Stryker restore ArrowFunction,BlockStatement,CallExpression,StringLiteral
        // Views shown before registration (layout restore of an extension's container) are buffered the same way.
        // Stryker disable next-line ArrowFunction,CallExpression: production module wiring — the producer is covered by the bindViewActivation unit tests, end to end by the view-container-switcher e2e scenario
        bindViewActivation(container.get(ViewsServiceDIToken).onDidShowView, (event) => service.activateByEvent(event));
        // Stryker disable next-line ArrowFunction,CallExpression: production module wiring — the producer is covered by the terminalCustomer.shellIntegration unit tests, end to end by the shell-integration-probe e2e scenario
        terminals().onDidRequestActivation((event) => void service.activateByEvent(event));

        // Stryker disable next-line CallExpression: production module wiring; behavior is covered by bindExtensionTasks unit tests and the extension-tasks e2e scenario
        bindExtensionTasks(
            container.get(TaskServiceDIToken),
            service,
            terminals(),
            // Stryker disable next-line StringLiteral,ObjectLiteral: the task log channel name and label are wiring; the "Tasks" channel shows up in the tasks e2e scenario
            logService.createLogger("tasks", { label: "Tasks" }),
        );
        // Stryker disable next-line CallExpression,StringLiteral,ObjectLiteral: production module wiring; behavior is covered by bindExtensionDebuggers unit tests and the extension-debug-provider e2e scenario
        bindExtensionDebuggers(container.get(DebugServiceDIToken), service.extensions, logger);
        // Stryker disable next-line CallExpression,StringLiteral,ObjectLiteral: production module wiring; behavior is covered by bindExtensionTerminalProfiles unit tests and the extension-terminal-profile e2e scenario
        bindExtensionTerminalProfiles(container.get(TerminalProfileServiceDIToken), service, logger);
        // Stryker disable next-line CallExpression: production module wiring; behavior is covered by bindExtensionAuthentication unit tests and the authentication-sign-in e2e scenario
        bindExtensionAuthentication(container.get(AuthenticationServiceDIToken), service, logger);
        // Stryker disable next-line CallExpression,ArrowFunction: production module wiring; `${extensionInstallFolder:…}` is covered by the resolver unit tests
        container.get(ConfigurationResolverServiceDIToken).setExtensions((id) => service.getExtension(id));

        // Stryker disable CallExpression,BlockStatement,StringLiteral: production module wiring (like `storageHomes`/`secrets` above) — the decision lives in `ExtensionService.acceptWorkspace`, covered by its unit tests; end-to-end — e2e scenarios activation-workspace-contains, workspaceFile and multiRoot
        const workspaceContext = container.get(IWorkspaceContextServiceDIToken);
        workspaceContext.onDidChangeWorkspaceFolders(() => {
            void service.acceptWorkspace(workspaceContext.getWorkspace()).catch((err: unknown) => {
                logger.error("extension host update on workspace change failed", err);
            });
        });
        // Stryker restore CallExpression,BlockStatement,StringLiteral

        // Like upstream `_invalidateExtensionCollections`.
        // Stryker disable ArrowFunction,MethodExpression,ConditionalExpression,EqualityOperator,CallExpression: production module wiring — the decision lives in `EnvironmentVariableService.setInstalledExtensions`, covered by unit tests
        container
            .get(EnvironmentVariableServiceDIToken)
            .setInstalledExtensions((id) => ctx.extensions.some((ext) => extensionKey(ext.id) === extensionKey(id)));
        // Stryker restore ArrowFunction,MethodExpression,ConditionalExpression,EqualityOperator,CallExpression

        // Stryker disable ObjectLiteral,ArrowFunction,BlockStatement,StringLiteral,CallExpression,BooleanLiteral,ArrayDeclaration: production module wiring — the decisions live in `ExtensionUrlHandler`/`installedExtensionDisplayName`, covered by unit tests; end-to-end — e2e scenario extension-uri-handler
        const host = container.get(ExtensionHostDIToken);
        const notifications = container.get(NotificationServiceDIToken);
        const urlHandler = new ExtensionUrlHandler({
            handlers: host.uriHandlers,
            activateByEvent: (event) => service.activateByEvent(event),
            extensionDisplayName: (id) => installedExtensionDisplayName(ctx.extensions, id),
            confirm: (message) =>
                container
                    .get(DialogServiceDIToken)
                    .confirm({ title: "Open URI", message, confirmLabel: "Open", defaultButton: "confirm" }),
            confirmedExtensionIds: () =>
                container.get(IConfigurationServiceDIToken).get(CONFIRMED_URI_HANDLER_EXTENSION_IDS_SETTING),
            notifyNotInstalled: (id) => {
                notifications.show({
                    severity: "warn",
                    message: `Extension '${id}' is not installed, so it cannot open this URI.`,
                    modal: false,
                    items: [],
                });
            },
            logger,
        });
        container.get(URLServiceDIToken).registerHandler(urlHandler);
        // Stryker restore ObjectLiteral,ArrowFunction,BlockStatement,StringLiteral,CallExpression,BooleanLiteral,ArrayDeclaration

        return service;
    });
};
