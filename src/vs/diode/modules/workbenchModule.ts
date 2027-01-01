import { onUnexpectedError } from "../../base/common/errors.ts";
import { getSystemShell } from "../../base/node/shell.ts";
import {
    ContextMenuController as EditorContextMenuController,
    ContextMenuControllerDIToken as EditorContextMenuControllerDIToken,
} from "../../editor/contrib/contextmenu/browser/contextMenuController.ts";
import {
    DocumentSemanticTokensFeature,
    DocumentSemanticTokensFeatureDIToken,
} from "../../editor/contrib/semanticTokens/browser/documentSemanticTokens.ts";
import { CommandActionsDIToken } from "../../platform/actions/common/commandAction.ts";
import { MenuContributionsDIToken } from "../../platform/actions/common/iMenuContribution.ts";
import { MenuRegistry, MenuRegistryDIToken } from "../../platform/actions/common/menuRegistry.ts";
import { MenuService, MenuServiceDIToken } from "../../platform/actions/common/menuService.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ContextKeyContributorsDIToken } from "../../platform/contextkey/common/contextKeyContributor.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import {
    ContextMenuService,
    ContextMenuServiceDIToken,
} from "../../platform/contextview/browser/contextMenuService.ts";
import { type ContainerModule, ServiceAccessorDIToken } from "../../platform/instantiation/common/diContainer.ts";
import { LabelServiceDIToken } from "../../platform/label/common/label.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { ProgressService, ProgressServiceDIToken } from "../../platform/progress/common/progressService.ts";
import { StateServiceDIToken } from "../../platform/state/common/iStateService.ts";
import { URLService, URLServiceDIToken } from "../../platform/url/common/url.ts";
import { IUserDataProfilesServiceDIToken } from "../../platform/userDataProfile/common/userDataProfile.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import {
    ExtensionViewWelcomes,
    ExtensionViewWelcomesDIToken,
} from "../../workbench/api/browser/extensionViewWelcomes.ts";
import {
    LanguageFeatureContextKeys,
    LanguageFeatureContextKeysDIToken,
} from "../../workbench/browser/languageFeatureContextKeys.ts";
import { MenuBarComponent, MenuBarComponentDIToken } from "../../workbench/browser/menuBarComponent.ts";
import {
    OpenFailureNotificationContribution,
    OpenFailureNotificationContributionDIToken,
} from "../../workbench/browser/openFailureNotificationContribution.ts";
import {
    AuxiliaryBarComponent,
    AuxiliaryBarComponentDIToken,
} from "../../workbench/browser/parts/auxiliarybar/auxiliaryBarComponent.ts";
import {
    AuxiliaryBarFocusContribution,
    AuxiliaryBarFocusContributionDIToken,
} from "../../workbench/browser/parts/auxiliarybar/auxiliaryBarFocusContribution.ts";
import {
    AuxiliaryBarService,
    AuxiliaryBarServiceDIToken,
} from "../../workbench/browser/parts/auxiliarybar/auxiliaryBarService.ts";
import {
    EditorPartComponent,
    EditorPartComponentDIToken,
} from "../../workbench/browser/parts/editor/editorPartComponent.ts";
import {
    ActiveEditorStatusSourceDIToken,
    EditorStatusContribution,
    EditorStatusContributionDIToken,
} from "../../workbench/browser/parts/editor/editorStatusContribution.ts";
import { GroupCornerStack, GroupCornerStackDIToken } from "../../workbench/browser/parts/editor/groupCornerStack.ts";
import {
    TabSwitcherComponent,
    TabSwitcherComponentDIToken,
} from "../../workbench/browser/parts/editor/tabSwitcherComponent.ts";
import { TextEditorPane } from "../../workbench/browser/parts/editor/textEditorPane.ts";
import {
    NotificationsComponent,
    NotificationsComponentDIToken,
} from "../../workbench/browser/parts/notifications/notificationsComponent.ts";
import { PanelComponent, PanelComponentDIToken } from "../../workbench/browser/parts/panel/panelComponent.ts";
import {
    PanelFocusContribution,
    PanelFocusContributionDIToken,
} from "../../workbench/browser/parts/panel/panelFocusContribution.ts";
import { PanelService, PanelServiceDIToken } from "../../workbench/browser/parts/panel/panelService.ts";
import {
    QuickInputComponent,
    QuickInputComponentDIToken,
} from "../../workbench/browser/parts/quickinput/quickInputComponent.ts";
import {
    QuickInputService,
    QuickInputServiceDIToken,
} from "../../workbench/browser/parts/quickinput/quickInputService.ts";
import { SidebarService, SidebarServiceDIToken } from "../../workbench/browser/parts/sidebar/sidebarService.ts";
import {
    ProgressStatusBarContribution,
    ProgressStatusBarContributionDIToken,
} from "../../workbench/browser/parts/statusbar/progressStatusBarContribution.ts";
import {
    StatusBarComponent,
    StatusBarComponentDIToken,
} from "../../workbench/browser/parts/statusbar/statusBarComponent.ts";
import {
    WindowTitleContribution,
    WindowTitleContributionDIToken,
} from "../../workbench/browser/parts/titlebar/windowTitleContribution.ts";
import {
    ViewProgressContribution,
    ViewProgressContributionDIToken,
} from "../../workbench/browser/parts/views/viewProgressContribution.ts";
import { ViewsService, ViewsServiceDIToken } from "../../workbench/browser/parts/views/viewsService.ts";
import {
    ViewTitleActionsContribution,
    ViewTitleActionsContributionDIToken,
} from "../../workbench/browser/parts/views/viewTitleActionsContribution.ts";
import { ResourceContextKeys, ResourceContextKeysDIToken } from "../../workbench/browser/resourceContextKeys.ts";
import {
    SetContextCommandContribution,
    SetContextCommandContributionDIToken,
} from "../../workbench/browser/setContextCommandContribution.ts";
import {
    TerminalRestartNotificationContribution,
    TerminalRestartNotificationContributionDIToken,
} from "../../workbench/browser/terminalRestartNotificationContribution.ts";
import {
    UndoRefusalNotificationContribution,
    UndoRefusalNotificationContributionDIToken,
} from "../../workbench/browser/undoRefusalNotificationContribution.ts";
import { WorkbenchComponent, WorkbenchComponentDIToken } from "../../workbench/browser/workbenchComponent.ts";
import { WorkbenchContextKeys, WorkbenchContextKeysDIToken } from "../../workbench/browser/workbenchContextKeys.ts";
import { WorkbenchStateService, WorkbenchStateServiceDIToken } from "../../workbench/browser/workbenchStateService.ts";
import {
    WorkbenchContributionsDIToken,
    WorkbenchContributionsRegistry,
    WorkbenchContributionsRegistryDIToken,
} from "../../workbench/common/workbenchContributionsRegistry.ts";
import {
    AccountsStatusBarContribution,
    AccountsStatusBarContributionDIToken,
} from "../../workbench/contrib/authentication/browser/accountsStatusBarContribution.ts";
import { BulkEditBuffers } from "../../workbench/contrib/bulkEdit/browser/bulkEditBuffers.ts";
import { IBulkEditBuffersDIToken } from "../../workbench/contrib/bulkEdit/common/iBulkEditBuffers.ts";
import {
    EditorLineNumberContextMenu,
    EditorLineNumberContextMenuDIToken,
    EditorLineNumberSourceDIToken,
} from "../../workbench/contrib/codeEditor/browser/editorLineNumberMenu.ts";
import {
    CodeLensHoverContribution,
    CodeLensHoverContributionDIToken,
    CodeLensHoverEditorSourceDIToken,
} from "../../workbench/contrib/codelens/browser/codeLensHoverContribution.ts";
import {
    BreakpointEditorContribution,
    BreakpointEditorContributionDIToken,
    BreakpointEditorSourceDIToken,
} from "../../workbench/contrib/debug/browser/breakpointEditorContribution.ts";
import { BreakpointInput, BreakpointInputDIToken } from "../../workbench/contrib/debug/browser/breakpointInput.ts";
import { BreakpointSources, openStackFrame } from "../../workbench/contrib/debug/browser/breakpointSources.ts";
import { BreakpointSourcesDIToken } from "../../workbench/contrib/debug/browser/breakpointsView.ts";
import {
    DebugConsoleQuickAccess,
    DebugConsoleQuickAccessDIToken,
} from "../../workbench/contrib/debug/browser/debugConsoleQuickAccess.ts";
import {
    closeSessionEditors,
    DebugContentProvider,
    DebugContentProviderDIToken,
} from "../../workbench/contrib/debug/browser/debugContentProvider.ts";
import {
    DebugEditorContribution,
    DebugEditorContributionDIToken,
    DebugEditorSourceDIToken,
} from "../../workbench/contrib/debug/browser/debugEditorContribution.ts";
import { DebugHoverWidget, DebugHoverWidgetDIToken } from "../../workbench/contrib/debug/browser/debugHover.ts";
import { DebugLifecycle, DebugLifecycleDIToken } from "../../workbench/contrib/debug/browser/debugLifecycle.ts";
import {
    DebugQuickAccessProviderDIToken,
    StartDebugQuickAccessProvider,
} from "../../workbench/contrib/debug/browser/debugQuickAccess.ts";
import {
    DebugExtensionActivatorDIToken,
    DebugService,
    DebugServiceDIToken,
    DebugServicePortsDIToken,
    NO_DEBUG_EXTENSIONS,
} from "../../workbench/contrib/debug/browser/debugService.ts";
import {
    DebugStatusContribution,
    DebugStatusContributionDIToken,
} from "../../workbench/contrib/debug/browser/debugStatus.ts";
import {
    DebugTerminalLauncher,
    DebugTerminalLauncherDIToken,
    HasChildProcessesDIToken,
} from "../../workbench/contrib/debug/browser/debugTerminal.ts";
import {
    DebugToolbar,
    DebugToolbarDIToken,
    DebugToolbarSessionSelect,
    DebugToolbarSessionSelectDIToken,
    DockedDebugToolbarItems,
    DockedDebugToolbarItemsDIToken,
} from "../../workbench/contrib/debug/browser/debugToolbar.ts";
import {
    DebugViewletComponent,
    DebugViewletComponentDIToken,
} from "../../workbench/contrib/debug/browser/debugViewlet.ts";
import {
    InlineValuesContribution,
    InlineValuesContributionDIToken,
    InlineValuesEditorSourceDIToken,
} from "../../workbench/contrib/debug/browser/inlineValuesContribution.ts";
import { LinkDetector, LinkDetectorDIToken } from "../../workbench/contrib/debug/browser/linkDetector.ts";
import { Repl, ReplDIToken } from "../../workbench/contrib/debug/browser/repl.ts";
import {
    StatusBarColorProvider,
    StatusBarColorProviderDIToken,
} from "../../workbench/contrib/debug/browser/statusbarColorProvider.ts";
import { REPL_VIEW_ID, VIEWLET_ID } from "../../workbench/contrib/debug/common/debug.ts";
import { hasChildProcesses } from "../../workbench/contrib/debug/node/terminals.ts";
import { createDiffEditorPaneFactory } from "../../workbench/contrib/diff/browser/diffEditorPaneFactory.ts";
import {
    DiffSnapshotRefreshContribution,
    DiffSnapshotRefreshContributionDIToken,
} from "../../workbench/contrib/diff/browser/diffSnapshotRefreshContribution.ts";
import {
    VscodeDiffCommandContribution,
    VscodeDiffCommandContributionDIToken,
} from "../../workbench/contrib/diff/browser/vscodeDiffCommandContribution.ts";
import {
    CopyPasteService,
    CopyPasteServiceDIToken,
} from "../../workbench/contrib/dropOrPasteInto/browser/copyPasteService.ts";
import {
    AutoRevealContribution,
    AutoRevealContributionDIToken,
} from "../../workbench/contrib/files/browser/autoRevealContribution.ts";
import {
    EXPLORER_VIEWLET_ID,
    ExplorerComponent,
    ExplorerComponentDIToken,
} from "../../workbench/contrib/files/browser/explorerComponent.ts";
import { ExplorerService, ExplorerServiceDIToken } from "../../workbench/contrib/files/browser/explorerService.ts";
import { WorkspaceFolderOpenerDIToken } from "../../workbench/contrib/files/browser/fileActions.ts";
import {
    FileOperationsService,
    FileOperationsServiceDIToken,
} from "../../workbench/contrib/files/browser/fileOperationsService.ts";
import {
    InputWidgetService,
    InputWidgetServiceDIToken,
} from "../../workbench/contrib/files/browser/inputWidgetService.ts";
import { OpenEditorsView, OpenEditorsViewDIToken } from "../../workbench/contrib/files/browser/openEditorsView.ts";
import {
    OpenFileCommandContribution,
    OpenFileCommandContributionDIToken,
} from "../../workbench/contrib/files/browser/openFileCommandContribution.ts";
import { FindComponent, FindComponentDIToken } from "../../workbench/contrib/find/browser/findComponent.ts";
import { FindService, FindServiceDIToken } from "../../workbench/contrib/find/browser/findService.ts";
import {
    FormatOnTypeService,
    FormatOnTypeServiceDIToken,
} from "../../workbench/contrib/format/browser/formatOnTypeService.ts";
import {
    DefinitionService,
    DefinitionServiceDIToken,
} from "../../workbench/contrib/gotoDefinition/browser/definitionService.ts";
import {
    GoToLocationsCommandContribution,
    GoToLocationsCommandContributionDIToken,
} from "../../workbench/contrib/gotoDefinition/browser/goToLocationsCommandContribution.ts";
import { HoverComponent, HoverComponentDIToken } from "../../workbench/contrib/hover/browser/hoverComponent.ts";
import { HoverService, HoverServiceDIToken } from "../../workbench/contrib/hover/browser/hoverService.ts";
import {
    InlayHintLinksService,
    InlayHintLinksServiceDIToken,
} from "../../workbench/contrib/inlayHints/browser/inlayHintLinksService.ts";
import {
    InlineCompletionsService,
    InlineCompletionsServiceDIToken,
} from "../../workbench/contrib/inlineCompletions/browser/inlineCompletionsService.ts";
import {
    LanguageStatusContribution,
    LanguageStatusContributionDIToken,
} from "../../workbench/contrib/languageStatus/browser/languageStatus.ts";
import {
    LargeFileFollowStatus,
    LargeFileFollowStatusDIToken,
} from "../../workbench/contrib/largeFile/browser/largeFileFollowStatus.ts";
import {
    LargeFileIndexingStatus,
    LargeFileIndexingStatusDIToken,
} from "../../workbench/contrib/largeFile/browser/largeFileIndexingStatus.ts";
import {
    LargeFileOptimizationsWarner,
    LargeFileOptimizationsWarnerDIToken,
} from "../../workbench/contrib/largeFile/browser/largeFileOptimizationsWarner.ts";
import {
    LinkedEditingService,
    LinkedEditingServiceDIToken,
} from "../../workbench/contrib/linkedEditing/browser/linkedEditingService.ts";
import {
    ExecuteLinkProviderCommandContribution,
    ExecuteLinkProviderCommandContributionDIToken,
} from "../../workbench/contrib/links/browser/executeLinkProviderCommand.ts";
import { LinksService, LinksServiceDIToken } from "../../workbench/contrib/links/browser/linksService.ts";
import {
    DiagnosticsEditorSourceDIToken,
    DiagnosticsService,
    DiagnosticsServiceDIToken,
} from "../../workbench/contrib/markers/browser/diagnosticsService.ts";
import {
    MarkerRevealTargetDIToken,
    ProblemsComponent,
    ProblemsComponentDIToken,
} from "../../workbench/contrib/markers/browser/problemsComponent.ts";
import {
    OutputChannelActions,
    OutputChannelActionsDIToken,
} from "../../workbench/contrib/output/browser/outputChannelActions.ts";
import { OutputComponent, OutputComponentDIToken } from "../../workbench/contrib/output/browser/outputComponent.ts";
import {
    ParameterHintsComponent,
    ParameterHintsComponentDIToken,
} from "../../workbench/contrib/parameterHints/browser/parameterHintsComponent.ts";
import {
    ParameterHintsService,
    ParameterHintsServiceDIToken,
} from "../../workbench/contrib/parameterHints/browser/parameterHintsService.ts";
import { createKeybindingsEditorPaneFactory } from "../../workbench/contrib/preferences/browser/keybindingsEditorPaneFactory.ts";
import {
    CommandsQuickAccessProvider,
    CommandsQuickAccessProviderDIToken,
} from "../../workbench/contrib/quickaccess/browser/commandsQuickAccessProvider.ts";
import {
    FilesQuickAccessProvider,
    FilesQuickAccessProviderDIToken,
} from "../../workbench/contrib/quickaccess/browser/filesQuickAccessProvider.ts";
import {
    GotoLineEditorSourceDIToken,
    GotoLineQuickAccessProvider,
    GotoLineQuickAccessProviderDIToken,
} from "../../workbench/contrib/quickaccess/browser/gotoLineQuickAccessProvider.ts";
import {
    GotoSymbolEditorSourceDIToken,
    GotoSymbolQuickAccessProvider,
    GotoSymbolQuickAccessProviderDIToken,
} from "../../workbench/contrib/quickaccess/browser/gotoSymbolQuickAccessProvider.ts";
import {
    OpenEditorsQuickAccessProvider,
    OpenEditorsQuickAccessProviderDIToken,
    OpenEditorsSourceDIToken,
} from "../../workbench/contrib/quickaccess/browser/openEditorsQuickAccessProvider.ts";
import { QUICK_ACCESS_PROVIDERS } from "../../workbench/contrib/quickaccess/browser/quickAccessProviders.ts";
import {
    QuickOpenService,
    QuickOpenServiceDIToken,
} from "../../workbench/contrib/quickaccess/browser/quickOpenService.ts";
import {
    WorkspaceSymbolsQuickAccessProvider,
    WorkspaceSymbolsQuickAccessProviderDIToken,
} from "../../workbench/contrib/quickaccess/browser/workspaceSymbolsQuickAccessProvider.ts";
import {
    QuickAccessProvidersDIToken,
    QuickAccessRegistry,
    QuickAccessRegistryDIToken,
} from "../../workbench/contrib/quickaccess/common/quickAccessRegistry.ts";
import {
    CallHierarchyComponent,
    CallHierarchyComponentDIToken,
} from "../../workbench/contrib/references/browser/callHierarchyComponent.ts";
import {
    ReferencesComponent,
    ReferencesComponentDIToken,
    ReferencesRevealTargetDIToken,
} from "../../workbench/contrib/references/browser/referencesComponent.ts";
import {
    ReferencesService,
    ReferencesServiceDIToken,
} from "../../workbench/contrib/references/browser/referencesService.ts";
import {
    TypeHierarchyComponent,
    TypeHierarchyComponentDIToken,
} from "../../workbench/contrib/references/browser/typeHierarchyComponent.ts";
import { RenameService, RenameServiceDIToken } from "../../workbench/contrib/rename/browser/renameService.ts";
import { ChangesComponent, ChangesComponentDIToken } from "../../workbench/contrib/scm/browser/changesComponent.ts";
import { ScmChangesService, ScmChangesServiceDIToken } from "../../workbench/contrib/scm/browser/changesService.ts";
import { CommandOriginalResourceProvider } from "../../workbench/contrib/scm/browser/commandOriginalResourceProvider.ts";
import { ScmGraphService, ScmGraphServiceDIToken } from "../../workbench/contrib/scm/browser/graphService.ts";
import {
    GraphViewComponent,
    GraphViewComponentDIToken,
} from "../../workbench/contrib/scm/browser/graphViewComponent.ts";
import {
    OriginalResourceProviderDIToken,
    QuickDiffEditorSourceDIToken,
    QuickDiffService,
    QuickDiffServiceDIToken,
} from "../../workbench/contrib/scm/browser/quickDiffService.ts";
import {
    ScmRepoStateService,
    ScmRepoStateServiceDIToken,
} from "../../workbench/contrib/scm/browser/repoStateService.ts";
import {
    ScmBusyContextContribution,
    ScmBusyContextContributionDIToken,
} from "../../workbench/contrib/scm/browser/scmBusyContextContribution.ts";
import { ScmInputComponent, ScmInputComponentDIToken } from "../../workbench/contrib/scm/browser/scmInputComponent.ts";
import {
    ScmStatusBarContribution,
    ScmStatusBarContributionDIToken,
} from "../../workbench/contrib/scm/browser/scmStatusBarContribution.ts";
import {
    SearchComponent,
    SearchComponentDIToken,
    SearchRevealTargetDIToken,
} from "../../workbench/contrib/search/browser/searchComponent.ts";
import {
    SmartSelectService,
    SmartSelectServiceDIToken,
} from "../../workbench/contrib/smartSelect/browser/smartSelectService.ts";
import { SnippetService, SnippetServiceDIToken } from "../../workbench/contrib/snippet/browser/snippetService.ts";
import {
    SnippetCodeActions,
    SnippetCodeActionsDIToken,
} from "../../workbench/contrib/snippets/browser/snippetCodeActions.ts";
import { SnippetsService, SnippetsServiceDIToken } from "../../workbench/contrib/snippets/browser/snippetsService.ts";
import {
    TabCompletionController,
    TabCompletionControllerDIToken,
} from "../../workbench/contrib/snippets/browser/tabCompletion.ts";
import {
    CompletionService,
    CompletionServiceDIToken,
} from "../../workbench/contrib/suggest/browser/completionService.ts";
import { SuggestComponent, SuggestComponentDIToken } from "../../workbench/contrib/suggest/browser/suggestComponent.ts";
import { TaskService, TaskServiceDIToken } from "../../workbench/contrib/tasks/browser/taskService.ts";
import {
    TaskStatusBarContribution,
    TaskStatusBarContributionDIToken,
} from "../../workbench/contrib/tasks/browser/taskStatusBarContribution.ts";
import {
    ProblemMatcherRegistry,
    ProblemMatcherRegistryDIToken,
} from "../../workbench/contrib/tasks/common/problemMatcherRegistry.ts";
import {
    TerminalColorsService,
    TerminalColorsServiceDIToken,
} from "../../workbench/contrib/terminal/browser/terminalColorsService.ts";
import { createTerminalEditorPaneFactory } from "../../workbench/contrib/terminal/browser/terminalEditorPaneFactory.ts";
import {
    TerminalEditorService,
    TerminalEditorServiceDIToken,
} from "../../workbench/contrib/terminal/browser/terminalEditorService.ts";
import {
    TerminalKeyRouting,
    TerminalKeyRoutingDIToken,
} from "../../workbench/contrib/terminal/browser/terminalKeyRouting.ts";
import {
    TerminalLaunchFailureContribution,
    TerminalLaunchFailureContributionDIToken,
} from "../../workbench/contrib/terminal/browser/terminalLaunchFailureContribution.ts";
import {
    TerminalNewDropdown,
    TerminalNewDropdownDIToken,
} from "../../workbench/contrib/terminal/browser/terminalNewDropdown.ts";
import {
    TerminalFocusFallbackDIToken,
    TerminalPanelComponent,
    TerminalPanelComponentDIToken,
} from "../../workbench/contrib/terminal/browser/terminalPanelComponent.ts";
import {
    TerminalProfileService,
    TerminalProfileServiceDIToken,
} from "../../workbench/contrib/terminal/browser/terminalProfileService.ts";
import { TerminalService, TerminalServiceDIToken } from "../../workbench/contrib/terminal/browser/terminalService.ts";
import {
    createDecoratedTerminalWidget,
    TerminalWidgetFactoryDIToken,
} from "../../workbench/contrib/terminal/browser/terminalWidgetFactory.ts";
import { DefaultShellResolverDIToken } from "../../workbench/contrib/terminal/common/defaultShell.ts";
import {
    EnvironmentVariableService,
    EnvironmentVariableServiceDIToken,
} from "../../workbench/contrib/terminal/common/environmentVariableService.ts";
import { createExtensionEnvironmentContributor } from "../../workbench/contrib/terminal/common/extensionEnvironment.ts";
import {
    ExtensionPtySessionFactoryDIToken,
    TerminalSessionFactoryDIToken,
} from "../../workbench/contrib/terminal/common/terminalSessionFactory.ts";
import { EmbeddedTerminalSession } from "../../workbench/contrib/terminal/node/embeddedTerminalSession.ts";
import { ExtensionPtySession } from "../../workbench/contrib/terminal/node/extensionPtySession.ts";
import { TerminalLinkOpener } from "../../workbench/contrib/terminalContrib/links/browser/terminalLinkOpener.ts";
import {
    TerminalLinkProviderService,
    TerminalLinkProviderServiceDIToken,
} from "../../workbench/contrib/terminalContrib/links/browser/terminalLinkProviderService.ts";
import {
    TerminalLinkQuickpick,
    TerminalLinkQuickpickDIToken,
} from "../../workbench/contrib/terminalContrib/links/browser/terminalLinkQuickpick.ts";
import {
    TerminalLinkOpenerDIToken,
    TerminalLinkService,
    TerminalLinkServiceDIToken,
} from "../../workbench/contrib/terminalContrib/links/browser/terminalLinkService.ts";
import {
    TerminalSelectionService,
    TerminalSelectionServiceDIToken,
} from "../../workbench/contrib/terminalContrib/selection/browser/terminalSelectionService.ts";
import {
    TestingDecorations,
    TestingDecorationsDIToken,
    TestingDecorationsEditorSourceDIToken,
} from "../../workbench/contrib/testing/browser/testingDecorations.ts";
import {
    TestingActiveEditorSourceDIToken,
    TestingEditorContextKeys,
    TestingEditorContextKeysDIToken,
} from "../../workbench/contrib/testing/browser/testingEditorContextKeys.ts";
import {
    TestingExplorerComponent,
    TestingExplorerComponentDIToken,
    TestingRevealTargetDIToken,
} from "../../workbench/contrib/testing/browser/testingExplorerView.ts";
import {
    TestingMessageDecorations,
    TestingMessageDecorationsDIToken,
    TestingMessagePeekDIToken,
    TestingMessagesEditorSourceDIToken,
} from "../../workbench/contrib/testing/browser/testingMessageDecorations.ts";
import {
    TestMessageDiffFactory,
    TestMessageDiffFactoryDIToken,
} from "../../workbench/contrib/testing/browser/testMessageDiff.ts";
import {
    TestResultsComponent,
    TestResultsComponentDIToken,
} from "../../workbench/contrib/testing/browser/testResultsView.ts";
import { TestRunUi } from "../../workbench/contrib/testing/browser/testRunUi.ts";
import {
    TestProfileService,
    TestProfileServiceDIToken,
} from "../../workbench/contrib/testing/common/testProfileService.ts";
import type { IResolvedTestRunRequest } from "../../workbench/contrib/testing/common/testResult.ts";
import {
    TestResultService,
    TestResultServiceDIToken,
} from "../../workbench/contrib/testing/common/testResultService.ts";
import {
    TestRunUiDIToken,
    TestService,
    TestServiceDIToken,
} from "../../workbench/contrib/testing/common/testService.ts";
import {
    ThemeConfigContribution,
    ThemeConfigContributionDIToken,
} from "../../workbench/contrib/themes/browser/themeConfigContribution.ts";
import { UserDataProfileWorkspaceOpener } from "../../workbench/contrib/userDataProfile/browser/userDataProfileWorkspaceOpener.ts";
import {
    AuthenticationAccessService,
    AuthenticationAccessServiceDIToken,
} from "../../workbench/services/authentication/common/authenticationAccessService.ts";
import {
    AuthenticationRequestsService,
    AuthenticationRequestsServiceDIToken,
} from "../../workbench/services/authentication/common/authenticationRequestsService.ts";
import {
    AuthenticationService,
    AuthenticationServiceDIToken,
} from "../../workbench/services/authentication/common/authenticationService.ts";
import {
    AuthenticationUsageService,
    AuthenticationUsageServiceDIToken,
} from "../../workbench/services/authentication/common/authenticationUsageService.ts";
import {
    ConfigurationResolverService,
    ConfigurationResolverServiceDIToken,
} from "../../workbench/services/configurationResolver/browser/configurationResolverService.ts";
import { DecorationsServiceDIToken } from "../../workbench/services/decorations/common/decorations.ts";
import { DecorationsService } from "../../workbench/services/decorations/common/decorationsService.ts";
import { DialogService, DialogServiceDIToken } from "../../workbench/services/dialogs/browser/dialogService.ts";
import {
    FileDialogService,
    FileDialogServiceDIToken,
} from "../../workbench/services/dialogs/browser/fileDialogService.ts";
import { EditorGroupsService } from "../../workbench/services/editor/browser/editorGroupsService.ts";
import {
    EditorPaneFactoriesDIToken,
    type EditorPaneFactoryCtor,
} from "../../workbench/services/editor/browser/editorPaneFactory.ts";
import { EditorService } from "../../workbench/services/editor/browser/editorService.ts";
import {
    TextEditorPaneBuilder,
    TextEditorPaneBuilderDIToken,
} from "../../workbench/services/editor/browser/textEditorPaneBuilder.ts";
import { EditorGroupsServiceDIToken } from "../../workbench/services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken } from "../../workbench/services/editor/common/editorService.ts";
import {
    ExtensionHostStopperDIToken,
    NO_EXTENSION_HOSTS,
} from "../../workbench/services/extensions/common/extensions.ts";
import { ExternalOpenerDIToken } from "../../workbench/services/externalOpener/common/iExternalOpener.ts";
import {
    ExternalOpenerService,
    spawnDetached,
} from "../../workbench/services/externalOpener/node/externalOpenerService.ts";
import { FocusTracker, FocusTrackerDIToken } from "../../workbench/services/focus/browser/focusTracker.ts";
import {
    EditorHistoryService,
    EditorHistoryServiceDIToken,
} from "../../workbench/services/history/browser/editorHistoryService.ts";
import {
    HistoryEditorSourceDIToken,
    HistoryGroupsSourceDIToken,
    HistoryService,
    HistoryServiceDIToken,
    JumpRecorderDIToken,
} from "../../workbench/services/history/browser/historyService.ts";
import { LastActiveWorkspaceRootDIToken } from "../../workbench/services/history/browser/lastActiveWorkspaceRoot.ts";
import { HostService, HostServiceDIToken } from "../../workbench/services/host/browser/hostService.ts";
import {
    ManagedHoverService,
    ManagedHoverServiceDIToken,
} from "../../workbench/services/hover/browser/managedHoverService.ts";
import {
    KeybindingDispatcher,
    KeybindingDispatcherDIToken,
} from "../../workbench/services/keybinding/browser/keybindingDispatcher.ts";
import { LabelService } from "../../workbench/services/label/common/labelService.ts";
import {
    LanguageStatusService,
    LanguageStatusServiceDIToken,
} from "../../workbench/services/languageStatus/common/languageStatusService.ts";
import { LayoutService, LayoutServiceDIToken } from "../../workbench/services/layout/browser/layoutService.ts";
import {
    LifecycleService,
    LifecycleServiceDIToken,
} from "../../workbench/services/lifecycle/browser/lifecycleService.ts";
import {
    NotificationService,
    NotificationServiceDIToken,
} from "../../workbench/services/notification/browser/notificationService.ts";
import { OpenerService, OpenerServiceDIToken } from "../../workbench/services/opener/browser/openerService.ts";
import { OutputChannelRegistryDIToken } from "../../workbench/services/output/common/output.ts";
import { OutputChannelRegistry } from "../../workbench/services/output/common/outputChannelRegistry.ts";
import { OutputService, OutputServiceDIToken } from "../../workbench/services/output/common/outputService.ts";
import { FileSearchService } from "../../workbench/services/search/browser/fileSearchService.ts";
import { FileSearchServiceDIToken } from "../../workbench/services/search/common/fileSearch.ts";
import { TextSearchServiceDIToken } from "../../workbench/services/search/common/textSearch.ts";
import { TextSearchService } from "../../workbench/services/search/node/textSearchService.ts";
import {
    StatusBarService,
    StatusBarServiceDIToken,
} from "../../workbench/services/statusbar/common/statusBarService.ts";
import {
    TerminalEnvContextKeysContribution,
    TerminalEnvContextKeysContributionDIToken,
} from "../../workbench/services/terminalEnvironment/node/terminalEnvContextKeysContribution.ts";
import {
    TerminalEnvStatusContribution,
    TerminalEnvStatusContributionDIToken,
} from "../../workbench/services/terminalEnvironment/node/terminalEnvStatusContribution.ts";
import {
    TextFileModelService,
    TextFileModelServiceDIToken,
} from "../../workbench/services/textfile/common/textFileModelService.ts";
import {
    HostColorSchemeService,
    HostColorSchemeServiceDIToken,
} from "../../workbench/services/themes/browser/hostColorSchemeService.ts";
import {
    UserActivityService,
    UserActivityServiceDIToken,
} from "../../workbench/services/userActivity/common/userActivityService.ts";
import { IUserDataProfileServiceDIToken } from "../../workbench/services/userDataProfile/common/userDataProfile.ts";
import {
    WorkspaceEditingService,
    WorkspaceEditingServiceDIToken,
    WorkspaceFoldersTargetDIToken,
} from "../../workbench/services/workspaces/browser/workspaceEditingService.ts";
import {
    MENU_CONTRIBUTIONS,
    WORKBENCH_ACTIONS,
    WORKBENCH_CONTEXT_KEY_CONTRIBUTORS,
    WORKBENCH_CONTRIBUTIONS,
} from "../../workbench/workbench.common.main.ts";

import {
    configurationManagerPorts,
    debuggerGuessPorts,
    debugTaskRunnerPorts,
    debugVariableResolver,
    saveAllBeforeDebugStart,
} from "./debugPorts.ts";

const EDITOR_PANE_FACTORIES: readonly EditorPaneFactoryCtor[] = [
    createKeybindingsEditorPaneFactory,
    createDiffEditorPaneFactory,
    createTerminalEditorPaneFactory,
];

export const workbenchModule: ContainerModule = (container) => {
    container.bind(StatusBarServiceDIToken, StatusBarService);
    container.bind(ProgressServiceDIToken, ProgressService);
    container.bind(ProgressStatusBarContributionDIToken, ProgressStatusBarContribution);
    container.bind(KeybindingDispatcherDIToken, KeybindingDispatcher);
    container.bind(DialogServiceDIToken, DialogService);
    container.bind(FileDialogServiceDIToken, FileDialogService);
    container.bind(NotificationServiceDIToken, NotificationService);
    container.bind(NotificationsComponentDIToken, NotificationsComponent);
    container.bind(OpenFailureNotificationContributionDIToken, OpenFailureNotificationContribution);
    container.bind(TerminalRestartNotificationContributionDIToken, TerminalRestartNotificationContribution);
    container.bind(TerminalLaunchFailureContributionDIToken, TerminalLaunchFailureContribution);
    container.bind(LargeFileOptimizationsWarnerDIToken, LargeFileOptimizationsWarner);
    container.bind(LargeFileIndexingStatusDIToken, LargeFileIndexingStatus);
    container.bind(LanguageStatusServiceDIToken, LanguageStatusService);
    container.bind(LanguageStatusContributionDIToken, LanguageStatusContribution);
    container.bind(LargeFileFollowStatusDIToken, LargeFileFollowStatus);
    container.bind(UndoRefusalNotificationContributionDIToken, UndoRefusalNotificationContribution);
    container.bind(ExternalOpenerDIToken, () => {
        const notifications = container.get(NotificationServiceDIToken);
        return new ExternalOpenerService({
            platform: process.platform,
            env: process.env,
            launch: spawnDetached,
            clipboard: container.get(ClipboardDIToken),
            showInfo: (message) => {
                notifications.show({ severity: "info", message, modal: false, items: [] });
            },
        });
    });
    container.bind(URLServiceDIToken, URLService);
    container.bind(LifecycleServiceDIToken, LifecycleService);
    container.bind(DecorationsServiceDIToken, DecorationsService);
    container.bind(ExplorerServiceDIToken, ExplorerService);
    container.bind(ExplorerComponentDIToken, ExplorerComponent);
    container.bind(OpenEditorsViewDIToken, OpenEditorsView);
    container.bind(TextSearchServiceDIToken, TextSearchService);
    container.bind(SearchComponentDIToken, SearchComponent);
    container.bind(FileOperationsServiceDIToken, FileOperationsService);
    container.bind(LanguageFeatureContextKeysDIToken, LanguageFeatureContextKeys);
    container.bind(ResourceContextKeysDIToken, ResourceContextKeys);
    container.bind(InputWidgetServiceDIToken, InputWidgetService);
    container.bind(QuickInputComponentDIToken, QuickInputComponent);
    container.bind(QuickInputServiceDIToken, QuickInputService);
    container.bind(FileSearchServiceDIToken, FileSearchService);
    container.bind(GotoLineEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(GotoSymbolEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(OpenEditorsSourceDIToken, () => {
        const editors = container.get(EditorServiceDIToken);
        const groups = container.get(EditorGroupsServiceDIToken);
        return {
            getOpenEditorsMru: () => groups.getOpenEditorsMru(),
            displayName: (editor) => editors.displayName(editor),
            revealPane: (editor) => {
                groups.revealPane(editor);
            },
        };
    });
    container.bind(FilesQuickAccessProviderDIToken, FilesQuickAccessProvider);
    container.bind(CommandsQuickAccessProviderDIToken, CommandsQuickAccessProvider);
    container.bind(GotoLineQuickAccessProviderDIToken, GotoLineQuickAccessProvider);
    container.bind(GotoSymbolQuickAccessProviderDIToken, GotoSymbolQuickAccessProvider);
    container.bind(OpenEditorsQuickAccessProviderDIToken, OpenEditorsQuickAccessProvider);
    container.bind(WorkspaceSymbolsQuickAccessProviderDIToken, WorkspaceSymbolsQuickAccessProvider);
    container.bind(QuickAccessProvidersDIToken, () => [
        ...QUICK_ACCESS_PROVIDERS,
        { prefix: StartDebugQuickAccessProvider.PREFIX, provider: DebugQuickAccessProviderDIToken },
        { prefix: DebugConsoleQuickAccess.PREFIX, provider: DebugConsoleQuickAccessDIToken },
    ]);
    container.bind(QuickAccessRegistryDIToken, QuickAccessRegistry);
    container.bind(QuickOpenServiceDIToken, QuickOpenService);
    // A new folder with a different profile reloads the window into it instead of switching folders: the profile is fixed per process.
    container.bind(
        WorkspaceFolderOpenerDIToken,
        () =>
            new UserDataProfileWorkspaceOpener(
                container.get(WorkbenchComponentDIToken),
                container.get(IUserDataProfilesServiceDIToken),
                container.get(IUserDataProfileServiceDIToken),
                container.get(ServiceAccessorDIToken),
                // Stryker disable next-line StringLiteral: log channel name
                container.get(ILogServiceDIToken).createLogger("profiles"),
                container.get(WorkspaceEditingServiceDIToken),
            ),
    );
    container.bind(WorkspaceFoldersTargetDIToken, () => container.get(WorkbenchComponentDIToken));
    // The extension host module replaces it with the extension service.
    container.bind(ExtensionHostStopperDIToken, () => NO_EXTENSION_HOSTS);
    container.bind(WorkspaceEditingServiceDIToken, WorkspaceEditingService);
    container.bind(TextFileModelServiceDIToken, TextFileModelService);
    container.bind(TextEditorPaneBuilderDIToken, TextEditorPaneBuilder);
    container.bind(DocumentSemanticTokensFeatureDIToken, DocumentSemanticTokensFeature);
    container.bind(EditorGroupsServiceDIToken, EditorGroupsService);
    container.bind(LabelServiceDIToken, LabelService);
    container.bind(EditorServiceDIToken, EditorService);
    container.bind(EditorPaneFactoriesDIToken, () => EDITOR_PANE_FACTORIES.map((create) => create(container)));
    // Edits to an open resource go through the buffer, not disk (or buffer and file diverge), as one undo step in the tab's bucket.
    container.bind(
        IBulkEditBuffersDIToken,
        () => new BulkEditBuffers(container.get(EditorServiceDIToken), container.get(TextFileModelServiceDIToken)),
    );
    container.bind(EditorPartComponentDIToken, EditorPartComponent);
    container.bind(GroupCornerStackDIToken, () => new GroupCornerStack());
    container.bind(TabSwitcherComponentDIToken, TabSwitcherComponent);
    container.bind(SuggestComponentDIToken, SuggestComponent);
    container.bind(CompletionServiceDIToken, CompletionService);
    container.bind(InlineCompletionsServiceDIToken, InlineCompletionsService);
    container.bind(DefinitionServiceDIToken, DefinitionService);
    container.bind(GoToLocationsCommandContributionDIToken, GoToLocationsCommandContribution);
    container.bind(HoverComponentDIToken, HoverComponent);
    container.bind(HoverServiceDIToken, HoverService);
    container.bind(LinkedEditingServiceDIToken, LinkedEditingService);
    container.bind(CopyPasteServiceDIToken, CopyPasteService);
    container.bind(SnippetServiceDIToken, SnippetService);
    container.bind(SnippetsServiceDIToken, SnippetsService);
    container.bind(SnippetCodeActionsDIToken, SnippetCodeActions);
    container.bind(TabCompletionControllerDIToken, TabCompletionController);
    container.bind(LinksServiceDIToken, LinksService);
    container.bind(InlayHintLinksServiceDIToken, InlayHintLinksService);
    container.bind(FormatOnTypeServiceDIToken, FormatOnTypeService);
    container.bind(ParameterHintsComponentDIToken, ParameterHintsComponent);
    container.bind(ParameterHintsServiceDIToken, ParameterHintsService);
    // Stryker disable next-line CallExpression: DI binding without a unit test; end-to-end — e2e scenario call-hierarchy
    container.bind(CallHierarchyComponentDIToken, CallHierarchyComponent);
    // Stryker disable next-line CallExpression: DI binding without a unit test; end-to-end — e2e scenario type-hierarchy
    container.bind(TypeHierarchyComponentDIToken, TypeHierarchyComponent);
    container.bind(ReferencesComponentDIToken, ReferencesComponent);
    container.bind(ReferencesServiceDIToken, ReferencesService);
    container.bind(RenameServiceDIToken, RenameService);
    container.bind(SmartSelectServiceDIToken, SmartSelectService);
    container.bind(HistoryEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(HistoryGroupsSourceDIToken, () => container.get(EditorGroupsServiceDIToken));
    container.bind(HistoryServiceDIToken, HistoryService);
    container.bind(JumpRecorderDIToken, () => container.get(HistoryServiceDIToken));
    container.bind(EditorHistoryServiceDIToken, EditorHistoryService);
    // Resolved on the call: the history depends on the editor service, which asks for the root.
    container.bind(LastActiveWorkspaceRootDIToken, () => ({
        getLastActiveWorkspaceRoot: () => container.get(EditorHistoryServiceDIToken).getLastActiveWorkspaceRoot(),
    }));
    container.bind(FindComponentDIToken, FindComponent);
    container.bind(FindServiceDIToken, FindService);
    container.bind(ActiveEditorStatusSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(EditorStatusContributionDIToken, EditorStatusContribution);
    container.bind(TerminalEnvStatusContributionDIToken, TerminalEnvStatusContribution);
    container.bind(TerminalEnvContextKeysContributionDIToken, TerminalEnvContextKeysContribution);
    container.bind(TerminalKeyRoutingDIToken, TerminalKeyRouting);
    container.bind(ManagedHoverServiceDIToken, ManagedHoverService);
    container.bind(StatusBarComponentDIToken, StatusBarComponent);
    container.bind(WorkbenchContributionsDIToken, () => WORKBENCH_CONTRIBUTIONS);
    container.bind(WorkbenchContributionsRegistryDIToken, WorkbenchContributionsRegistry);
    container.bind(MenuContributionsDIToken, () => MENU_CONTRIBUTIONS);
    container.bind(CommandActionsDIToken, () => WORKBENCH_ACTIONS);
    container.bind(MenuRegistryDIToken, MenuRegistry);
    container.bind(MenuServiceDIToken, MenuService);
    container.bind(ContextMenuServiceDIToken, ContextMenuService);
    container.bind(EditorContextMenuControllerDIToken, EditorContextMenuController);
    container.bind(AutoRevealContributionDIToken, AutoRevealContribution);
    container.bind(HostColorSchemeServiceDIToken, HostColorSchemeService);
    container.bind(HostServiceDIToken, HostService);
    container.bind(UserActivityServiceDIToken, UserActivityService);
    container.bind(ThemeConfigContributionDIToken, ThemeConfigContribution);
    container.bind(WindowTitleContributionDIToken, WindowTitleContribution);
    container.bind(OpenFileCommandContributionDIToken, OpenFileCommandContribution);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario extension-storage
    container.bind(SetContextCommandContributionDIToken, SetContextCommandContribution);
    container.bind(PanelServiceDIToken, PanelService);
    container.bind(PanelComponentDIToken, PanelComponent);
    container.bind(PanelFocusContributionDIToken, PanelFocusContribution);
    container.bind(AuxiliaryBarServiceDIToken, AuxiliaryBarService);
    container.bind(AuxiliaryBarComponentDIToken, AuxiliaryBarComponent);
    container.bind(AuxiliaryBarFocusContributionDIToken, AuxiliaryBarFocusContribution);
    container.bind(ProblemsComponentDIToken, ProblemsComponent);
    container.bind(OutputChannelRegistryDIToken, () => new OutputChannelRegistry());
    container.bind(OutputServiceDIToken, OutputService);
    container.bind(OutputComponentDIToken, OutputComponent);
    container.bind(OutputChannelActionsDIToken, OutputChannelActions);
    container.bind(EnvironmentVariableServiceDIToken, EnvironmentVariableService);
    // Stryker disable ArrowFunction,BlockStatement,EqualityOperator,StringLiteral,ConditionalExpression,CallExpression,ObjectLiteral: production module wiring — the decisions live in `createExtensionEnvironmentContributor`/`buildEnv`/`getShellIntegrationInjection`, covered by unit tests; end-to-end — e2e scenarios extension-environment-collection, terminal-shell-integration
    container.bind(TerminalSessionFactoryDIToken, () => {
        const environment = createExtensionEnvironmentContributor(
            () => container.get(EnvironmentVariableServiceDIToken).mergedCollection,
            container.get(IWorkspaceContextServiceDIToken),
            process.platform === "win32",
        );
        const logger = container.get(ILogServiceDIToken).createLogger("terminal", { label: "Terminal" });
        return (options) => new EmbeddedTerminalSession(options, environment, logger);
    });
    // Stryker restore ArrowFunction,BlockStatement,EqualityOperator,StringLiteral,ConditionalExpression,CallExpression,ObjectLiteral
    // Stryker disable next-line ArrowFunction,CallExpression: DI binding without a unit test; end-to-end — e2e scenario extension-terminal
    container.bind(ExtensionPtySessionFactoryDIToken, () => (options) => new ExtensionPtySession(options));
    container.bind(TerminalServiceDIToken, TerminalService);
    container.bind(TerminalProfileServiceDIToken, TerminalProfileService);
    container.bind(TerminalNewDropdownDIToken, TerminalNewDropdown);
    container.bind(AuthenticationServiceDIToken, AuthenticationService);
    container.bind(AuthenticationRequestsServiceDIToken, AuthenticationRequestsService);
    container.bind(AuthenticationAccessServiceDIToken, AuthenticationAccessService);
    container.bind(AuthenticationUsageServiceDIToken, AuthenticationUsageService);
    // Stryker disable next-line ArrowFunction,CallExpression: DI binding without a unit test (the test profile sets its own shell); end-to-end — e2e scenario tasks
    container.bind(DefaultShellResolverDIToken, () => () => getSystemShell());
    // Stryker disable next-line ArrowFunction,CallExpression: DI binding (the test profile binds a ready registry of its own); end-to-end — e2e scenario tsc-problem-matcher-task
    container.bind(ProblemMatcherRegistryDIToken, () => new ProblemMatcherRegistry());
    container.bind(ConfigurationResolverServiceDIToken, ConfigurationResolverService);
    container.bind(TaskServiceDIToken, TaskService);
    container.bind(TestResultServiceDIToken, TestResultService);
    container.bind(TestRunUiDIToken, TestRunUi);
    container.bind(TestServiceDIToken, TestService);
    // The extension host module replaces it with the extension service.
    container.bind(DebugExtensionActivatorDIToken, () => NO_DEBUG_EXTENSIONS);
    container.bind(DebugServicePortsDIToken, () => {
        const configuration = container.get(IConfigurationServiceDIToken);
        const textFiles = container.get(TextFileModelServiceDIToken);
        return {
            contextKeys: container.get(ContextKeyServiceDIToken),
            state: container.get(StateServiceDIToken),
            textFiles: { isDirty: (resource) => textFiles.get(resource)?.isModified ?? false },
            logger: container.get(ILogServiceDIToken).createLogger("debug", { label: "Debug" }),
            notifications: container.get(NotificationServiceDIToken),
            // Looked up when used: the extension service of the full app is built with the extension host, whose debug
            // sink and `contributes.debuggers` need this service.
            extensions: {
                activateByEvent: (event) => container.get(DebugExtensionActivatorDIToken).activateByEvent(event),
                whenInstalledExtensionsRegistered: () =>
                    container.get(DebugExtensionActivatorDIToken).whenInstalledExtensionsRegistered(),
            },
            guess: debuggerGuessPorts(container),
            activeEditorResource: () => container.get(EditorServiceDIToken).getActiveEditor()?.uri.toString(),
            workspace: container.get(IWorkspaceContextServiceDIToken),
            replConfiguration: () => ({
                collapseIdenticalLines: configuration.get("debug.console.collapseIdenticalLines"),
                maximumLines: configuration.get("debug.console.maximumLines"),
            }),
            configurationManager: configurationManagerPorts(container),
            tasks: debugTaskRunnerPorts(container),
            saveAllBeforeStart: () => saveAllBeforeDebugStart(container),
            terminalLauncher: container.get(DebugTerminalLauncherDIToken),
            variables: debugVariableResolver(container),
            debugConfiguration: () => ({
                openDebug: configuration.get("debug.openDebug"),
                autoExpandLazyVariables: configuration.get("debug.autoExpandLazyVariables"),
                internalConsoleOptions: configuration.get("debug.internalConsoleOptions"),
                console: { closeOnEnd: configuration.get("debug.console.closeOnEnd") },
                allowBreakpointsEverywhere: configuration.get("debug.allowBreakpointsEverywhere"),
                focusEditorOnBreak: configuration.get("debug.focusEditorOnBreak"),
                showSubSessionsInToolBar: configuration.get("debug.showSubSessionsInToolBar"),
                openExplorerOnEnd: configuration.get("debug.openExplorerOnEnd"),
                closeReadonlyTabsOnEnd: configuration.get("debug.closeReadonlyTabsOnEnd"),
            }),
            openStackFrame: (stackFrame, options) =>
                openStackFrame(
                    container.get(EditorServiceDIToken),
                    container.get(JumpRecorderDIToken),
                    stackFrame,
                    options,
                ),
            onDidSaveTextFile: (listener) =>
                textFiles.onDidSaveModel((model) => {
                    listener(model.uri);
                }),
            openViewlet: () => {
                container.get(ViewsServiceDIToken).openViewContainer(VIEWLET_ID);
            },
            openRepl: () => {
                container.get(ViewsServiceDIToken).openView(REPL_VIEW_ID, false);
            },
            closeRepl: () => {
                // Hides the panel only while the console is its active view, as upstream's visibility check.
                container.get(ViewsServiceDIToken).closeView(REPL_VIEW_ID);
            },
            openExplorer: () => {
                if (container.get(LayoutServiceDIToken).isSidebarVisible()) {
                    container.get(SidebarServiceDIToken).showViewlet(EXPLORER_VIEWLET_ID, true, false);
                }
            },
            closeSessionEditors: (sessionId) => {
                closeSessionEditors(container.get(EditorServiceDIToken), sessionId);
            },
            // Looked up when used: the test service debugs tests through this service.
            testing: {
                getResult: (runId) => container.get(TestResultServiceDIToken).getResult(runId),
                cancelTestRun: (runId) => {
                    container.get(TestServiceDIToken).cancelTestRun(runId);
                },
                runResolvedTests: (request) => {
                    container
                        .get(TestServiceDIToken)
                        .runResolvedTests(request as IResolvedTestRunRequest)
                        .catch(onUnexpectedError);
                },
            },
        };
    });
    container.bind(DebugQuickAccessProviderDIToken, StartDebugQuickAccessProvider);
    container.bind(DebugConsoleQuickAccessDIToken, DebugConsoleQuickAccess);
    container.bind(DebugLifecycleDIToken, DebugLifecycle);
    container.bind(DebugToolbarSessionSelectDIToken, DebugToolbarSessionSelect);
    container.bind(DebugToolbarDIToken, DebugToolbar);
    container.bind(DockedDebugToolbarItemsDIToken, DockedDebugToolbarItems);
    container.bind(StatusBarColorProviderDIToken, StatusBarColorProvider);
    container.bind(DebugStatusContributionDIToken, DebugStatusContribution);
    // Stryker disable next-line ArrowFunction: DI binding; the function itself is tested in `node/terminals.test.ts`
    container.bind(HasChildProcessesDIToken, () => hasChildProcesses);
    container.bind(DebugTerminalLauncherDIToken, DebugTerminalLauncher);
    container.bind(DebugServiceDIToken, DebugService);
    container.bind(BreakpointSourcesDIToken, BreakpointSources);
    container.bind(BreakpointInputDIToken, BreakpointInput);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario debug-breakpoints-gutter
    container.bind(BreakpointEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(BreakpointEditorContributionDIToken, BreakpointEditorContribution);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario debug-editor-commands
    container.bind(DebugEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(DebugEditorContributionDIToken, DebugEditorContribution);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario debug-inline-values
    container.bind(InlineValuesEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(InlineValuesContributionDIToken, InlineValuesContribution);
    container.bind(DebugContentProviderDIToken, DebugContentProvider);
    container.bind(DebugViewletComponentDIToken, DebugViewletComponent);
    container.bind(LinkDetectorDIToken, LinkDetector);
    container.bind(ReplDIToken, Repl);
    container.bind(DebugHoverWidgetDIToken, DebugHoverWidget);
    container.bind(TestProfileServiceDIToken, TestProfileService);
    container.bind(TestingExplorerComponentDIToken, TestingExplorerComponent);
    container.bind(TestResultsComponentDIToken, TestResultsComponent);
    container.bind(TestMessageDiffFactoryDIToken, TestMessageDiffFactory);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario testing-explorer
    container.bind(TestingRevealTargetDIToken, () => container.get(EditorServiceDIToken));
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — app test editorLineNumberMenu.app
    container.bind(EditorLineNumberSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(EditorLineNumberContextMenuDIToken, EditorLineNumberContextMenu);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — app test codeLensHoverContribution.app
    container.bind(CodeLensHoverEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(CodeLensHoverContributionDIToken, CodeLensHoverContribution);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario testing-gutter
    container.bind(TestingDecorationsEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(TestingDecorationsDIToken, TestingDecorations);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario testing-inline-messages
    container.bind(TestingMessagesEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario testing-inline-messages
    container.bind(TestingMessagePeekDIToken, () => container.get(TestResultsComponentDIToken));
    container.bind(TestingMessageDecorationsDIToken, TestingMessageDecorations);
    // Stryker disable next-line ArrowFunction: DI binding without a unit test; end-to-end — e2e scenario testing-inline-messages
    container.bind(TestingActiveEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(TestingEditorContextKeysDIToken, TestingEditorContextKeys);
    container.bind(TaskStatusBarContributionDIToken, TaskStatusBarContribution);
    container.bind(AccountsStatusBarContributionDIToken, AccountsStatusBarContribution);
    container.bind(TerminalFocusFallbackDIToken, () => container.get(EditorServiceDIToken));
    container.bind(TerminalColorsServiceDIToken, TerminalColorsService);
    container.bind(TerminalLinkOpenerDIToken, TerminalLinkOpener);
    container.bind(TerminalLinkProviderServiceDIToken, TerminalLinkProviderService);
    container.bind(TerminalLinkServiceDIToken, TerminalLinkService);
    container.bind(TerminalLinkQuickpickDIToken, TerminalLinkQuickpick);
    container.bind(TerminalSelectionServiceDIToken, TerminalSelectionService);
    container.bind(TerminalWidgetFactoryDIToken, () => {
        // The selection wraps the links: a Ctrl+drag selects, a Ctrl+click still reaches the link.
        const decorators = [container.get(TerminalLinkServiceDIToken), container.get(TerminalSelectionServiceDIToken)];
        return (instance) => createDecoratedTerminalWidget(instance, decorators);
    });
    container.bind(TerminalPanelComponentDIToken, TerminalPanelComponent);
    container.bind(TerminalEditorServiceDIToken, TerminalEditorService);
    container.bind(DiagnosticsEditorSourceDIToken, () => container.get(EditorServiceDIToken));
    container.bind(MarkerRevealTargetDIToken, () => container.get(EditorServiceDIToken));
    container.bind(SearchRevealTargetDIToken, () => container.get(EditorServiceDIToken));
    container.bind(ReferencesRevealTargetDIToken, () => container.get(EditorServiceDIToken));
    container.bind(DiagnosticsServiceDIToken, DiagnosticsService);
    // Gated on detached: on a diff tab getActiveEditor() returns one of its sides, but the diff has its own gutter markup.
    container.bind(QuickDiffEditorSourceDIToken, () => {
        const editors = container.get(EditorServiceDIToken);
        return {
            getActiveEditor: () => {
                const editor = editors.getActiveEditor();
                return editor !== null && !editor.detached ? editor : null;
            },
            getVisibleEditors: () =>
                container
                    .get(EditorGroupsServiceDIToken)
                    .groups.map((group) => group.activePane)
                    .filter((pane) => pane instanceof TextEditorPane),
            onActiveEditorChanged: (listener) => editors.onActiveEditorChanged(listener),
        };
    });
    container.bind(
        OriginalResourceProviderDIToken,
        () => new CommandOriginalResourceProvider(container.get(CommandRegistryDIToken)),
    );
    container.bind(QuickDiffServiceDIToken, QuickDiffService);
    container.bind(DiffSnapshotRefreshContributionDIToken, DiffSnapshotRefreshContribution);
    container.bind(VscodeDiffCommandContributionDIToken, VscodeDiffCommandContribution);
    container.bind(ExecuteLinkProviderCommandContributionDIToken, ExecuteLinkProviderCommandContribution);
    container.bind(ScmChangesServiceDIToken, ScmChangesService);
    container.bind(ChangesComponentDIToken, ChangesComponent);
    container.bind(ScmGraphServiceDIToken, ScmGraphService);
    container.bind(GraphViewComponentDIToken, GraphViewComponent);
    container.bind(ScmInputComponentDIToken, ScmInputComponent);
    container.bind(ScmRepoStateServiceDIToken, ScmRepoStateService);
    container.bind(ScmStatusBarContributionDIToken, ScmStatusBarContribution);
    container.bind(ScmBusyContextContributionDIToken, ScmBusyContextContribution);
    container.bind(LayoutServiceDIToken, LayoutService);
    container.bind(SidebarServiceDIToken, SidebarService);
    container.bind(ViewsServiceDIToken, ViewsService);
    container.bind(ExtensionViewWelcomesDIToken, ExtensionViewWelcomes);
    container.bind(OpenerServiceDIToken, OpenerService);
    container.bind(ViewProgressContributionDIToken, ViewProgressContribution);
    container.bind(ViewTitleActionsContributionDIToken, ViewTitleActionsContribution);
    container.bind(WorkbenchStateServiceDIToken, WorkbenchStateService);
    container.bind(FocusTrackerDIToken, FocusTracker);
    container.bind(ContextKeyContributorsDIToken, () => WORKBENCH_CONTEXT_KEY_CONTRIBUTORS);
    container.bind(WorkbenchContextKeysDIToken, WorkbenchContextKeys);
    container.bind(MenuBarComponentDIToken, MenuBarComponent);
    container.bind(WorkbenchComponentDIToken, WorkbenchComponent);
};
