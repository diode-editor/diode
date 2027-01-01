import type * as vscode from "vscode";

import { UI_LOCALE } from "../../../platform/environment/common/uiLocale.ts";

import { createApiCommands } from "./apiCommands.ts";
import { implementsApi } from "./apiSurface.ts";
import { buildCommandsNamespace } from "./commandsNamespace.ts";
import { createCommentsNoop } from "./commentsNoop.ts";
import { createDebugNamespace } from "./debugNamespace.ts";
import {
    Breakpoint,
    DebugAdapterExecutable,
    DebugAdapterInlineImplementation,
    DebugAdapterNamedPipeServer,
    DebugAdapterServer,
    DebugConfigurationProviderTriggerKind,
    DebugConsoleMode,
    DebugStackFrame,
    DebugThread,
    FunctionBreakpoint,
    SourceBreakpoint,
} from "./debugTypes.ts";
import { ExtHostEnvironmentVariableCollections } from "./environmentVariableCollection.ts";
import { parseWireEnvInitialize, parseWireEnvLogLevel } from "./envWire.ts";
import { createExtensionSecretsFactory, type IExtensionSecretsFactory } from "./extensionSecrets.ts";
import { createExtensionsNamespace } from "./extensionsNamespace.ts";
import { createAuthentication } from "./extHostAuthentication.ts";
import type { ExtHostNodeDebugAdapters } from "./extHostDebugAdapter.ts";
import type { IExtHostDisk } from "./extHostDisk.ts";
import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { ExtHostLogLevels } from "./extHostLogLevels.ts";
import type { SubprocessRpc } from "./extHostProtocol.ts";
import { createExtHostTesting } from "./extHostTesting.ts";
import { createExtHostTreeViews } from "./extHostTreeViews.ts";
import { createL10nNamespace } from "./l10nNamespace.ts";
import { createLanguagesNamespace } from "./languagesNamespace.ts";
import { createLmNoop } from "./lmNoop.ts";
import {
    LanguageModelChatMessage,
    LanguageModelChatMessageRole,
    LanguageModelChatToolMode,
    LanguageModelDataPart,
    LanguageModelError,
    LanguageModelPromptTsxPart,
    LanguageModelTextPart,
    LanguageModelToolCallPart,
    LanguageModelToolResult,
    LanguageModelToolResultPart,
    McpHttpServerDefinition,
    McpStdioServerDefinition,
} from "./lmTypes.ts";
import { QuickInputButtonLocation, QuickInputButtons } from "./quickInputButtons.ts";
import { createTasksNamespace } from "./tasksNamespace.ts";
import { createTelemetryLogger } from "./telemetryLogger.ts";
import { TerminalLink } from "./terminalLinks.ts";
import { createTerminalNamespace } from "./terminalNamespace.ts";
import {
    BranchCoverage,
    DeclarationCoverage,
    FileCoverage,
    StatementCoverage,
    TestCoverageCount,
    TestMessage,
    TestMessageStackFrame,
    TestRunProfileKind,
    TestRunRequest,
    TestTag,
} from "./testingTypes.ts";
import { TextEditorRevealType } from "./textEditorRevealType.ts";
import { CallHierarchyIncomingCall, CallHierarchyOutgoingCall } from "./vscodeCallHierarchyTypes.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { VSCODE_SHIM_VERSION } from "./vscodeShimVersion.ts";
import {
    CallHierarchyItem,
    CancellationError,
    CancellationTokenSource,
    CodeAction,
    CodeActionKind,
    CodeActionTriggerKind,
    CodeLens,
    Color,
    ColorInformation,
    ColorPresentation,
    ColorThemeKind,
    CommentMode,
    CommentThreadCollapsibleState,
    CommentThreadState,
    CompletionItem,
    CompletionItemKind,
    CompletionItemTag,
    CompletionList,
    CompletionTriggerKind,
    ConfigurationTarget,
    CustomExecution,
    DataTransfer,
    DataTransferItem,
    DecorationRangeBehavior,
    Diagnostic,
    DiagnosticRelatedInformation,
    DiagnosticSeverity,
    DiagnosticTag,
    DisposableImpl,
    DocumentDropOrPasteEditKind,
    DocumentHighlight,
    DocumentHighlightKind,
    DocumentLink,
    DocumentPasteEdit,
    DocumentPasteTriggerKind,
    DocumentSymbol,
    EndOfLine,
    EnvironmentVariableMutatorType,
    EvaluatableExpression,
    EventEmitter,
    ExtensionKind,
    ExtensionMode,
    FileChangeType,
    FileDecoration,
    FilePermission,
    FileSystemError,
    FileType,
    FoldingRange,
    FoldingRangeKind,
    Hover,
    IndentAction,
    InlayHint,
    InlayHintKind,
    InlayHintLabelPart,
    InlineCompletionItem,
    InlineCompletionList,
    InlineCompletionTriggerKind,
    InlineValueEvaluatableExpression,
    InlineValueText,
    InlineValueVariableLookup,
    InputBoxValidationSeverity,
    LanguageStatusSeverity,
    LinkedEditingRanges,
    Location,
    LogLevel,
    MarkdownString,
    NotebookCellKind,
    NotebookCellOutputItem,
    OverviewRulerLane,
    ParameterInformation,
    Position,
    ProcessExecution,
    ProgressLocation,
    QuickPickItemKind,
    Range,
    RelativePattern,
    Selection,
    SelectionRange,
    SemanticTokens,
    SemanticTokensBuilder,
    SemanticTokensEdit,
    SemanticTokensEdits,
    SemanticTokensLegend,
    ShellExecution,
    ShellQuoting,
    SignatureHelp,
    SignatureHelpTriggerKind,
    SignatureInformation,
    SnippetString,
    SnippetTextEdit,
    StatusBarAlignment,
    SymbolInformation,
    SymbolKind,
    SymbolTag,
    SyntaxTokenType,
    TabInputCustom,
    TabInputNotebook,
    TabInputNotebookDiff,
    TabInputTerminal,
    TabInputText,
    TabInputTextDiff,
    TabInputWebview,
    Task,
    TaskGroup,
    TaskPanelKind,
    TaskRevealKind,
    TaskScope,
    TelemetryTrustedValue,
    TerminalExitReason,
    TerminalLocation,
    TerminalProfile,
    TerminalShellExecutionCommandLineConfidence,
    TextDocumentChangeReason,
    TextDocumentSaveReason,
    TextEdit,
    TextEditorCursorStyle,
    TextEditorLineNumbersStyle,
    TextEditorSelectionChangeKind,
    ThemeColor,
    ThemeIcon,
    TreeItem,
    TreeItemCheckboxState,
    TreeItemCollapsibleState,
    TypeHierarchyItem,
    UIKind,
    Uri,
    ViewColumn,
    WorkspaceEdit,
} from "./vscodeTypes.ts";
import { createWindowNamespace, openBeforeShow } from "./windowNamespace.ts";
import {
    type IWireEnvInitialize,
    type IWireExtensionDescription,
    parseWireClipboardText,
    parseWireOpenExternalResult,
} from "./wireTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { createWorkspace } from "./workspaceNamespace.ts";

export interface IVscodeHost {
    readonly namespace: typeof vscode;
    readonly configStore: WorkspaceConfigStore;
    /** Filled by the subprocess entry point — only it sees the result of `activate()`. */
    readonly extensionExports: Map<string, unknown>;
    readonly secrets: IExtensionSecretsFactory;
    readonly environmentVariableCollections: ExtHostEnvironmentVariableCollections;
    /** Set by the extension overlay (`extensionApiFactory.ts`). */
    readonly owner: ExtensionOwner;
    readonly onDidReceiveCatalog: vscode.Event<readonly IWireExtensionDescription[]>;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Mutating actions go to the host as RPC requests: the shim has no direct reference to host services. */
export function buildVscodeNamespace(
    rpc: SubprocessRpc,
    disk: IExtHostDisk,
    nodeDebugAdapters?: ExtHostNodeDebugAdapters,
): IVscodeHost {
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk,
        owner: new ExtensionOwner(),
    };

    // The `env.initialize` seed arrives before the first activation; there are no terminal profiles, so `onDidChangeShell` never fires.
    const logLevels = new ExtHostLogLevels();
    let hostEnvironment: Omit<IWireEnvInitialize, "logLevel" | "channelLogLevels" | "extensionLogLevels"> =
        parseWireEnvInitialize(undefined);
    rpc.handleNotification("env.initialize", (params) => {
        const { logLevel, channelLogLevels, extensionLogLevels, ...rest } = parseWireEnvInitialize(params);
        hostEnvironment = rest;
        logLevels.initialize({ logLevel, channelLogLevels, extensionLogLevels });
    });
    const onDidChangeLogLevel = new EventEmitter<LogLevel>();
    rpc.handleNotification("env.didChangeLogLevel", (params) => {
        const { logLevel, channel } = parseWireEnvLogLevel(params);
        if (channel !== undefined) {
            logLevels.setChannelLevel(channel, logLevel);
            return;
        }
        if (logLevel === logLevels.getWindowLevel()) return;
        // The getter answers the new level by the time listeners run, as upstream.
        logLevels.setWindowLevel(logLevel);
        onDidChangeLogLevel.fire(logLevel);
    });

    // Terminals are shared by `window` and `tasks`: a `CustomExecution` pty attaches to the task's terminal.
    const terminals = createTerminalNamespace(rpc);
    // Deferred call: a row's command may be the extension's own, and `commands` is built after `window`.
    const treeViews = createExtHostTreeViews(rpc, {
        executeCommand: (id, ...args) => commands.executeCommand(id, ...args),
        owner: ctx.owner,
    });
    // Deferred call: `workspace` is built after `window`.
    const window = createWindowNamespace(
        ctx,
        terminals,
        treeViews,
        (uri) => workspace.asRelativePath(uri),
        () => workspace.workspaceFolders,
        logLevels,
    );
    const showWithoutOpening = window.showTextDocument;
    window.showTextDocument = openBeforeShow(showWithoutOpening, (uri) => workspace.openTextDocument(uri));
    // Deferred call: `tasks` is not built yet (it needs the `workspace` folders).
    const { workspace, referenceDocument } = createWorkspace(ctx, (type, provider) =>
        tasks.registerTaskProvider(type, provider),
    );
    // Built BEFORE languages: applyCodeAction runs the actions' commands.
    const apiCommands = createApiCommands({
        showTextDocument: (uri, options) => showWithoutOpening(uri, options),
        openExternal: (target) => env.openExternal(target),
        referenceDocument,
        // Deferred call: providers live in `languages`, whose code actions run `commands`.
        executeCompletionItemProvider: (...args) => executeProviders.completionItems(...args),
        executeCodeActionProvider: (...args) => executeProviders.codeActions(...args),
        executeHoverProvider: (...args) => executeProviders.hovers(...args),
        executeDocumentSymbolProvider: (document) => executeProviders.documentSymbols(document),
        executeHostCommand: (id, args) => rpc.request("commands.executeCommand", { id, args }),
    });
    const testing = createExtHostTesting(rpc);
    const commands = buildCommandsNamespace(
        rpc,
        () => window.activeTextEditor,
        ctx.owner,
        apiCommands,
        (arg) => testing.processArgument(treeViews.processArgument(arg)),
    );
    const { languages, executeProviders } = createLanguagesNamespace(ctx, {
        applyEdit: (edit, metadata) => workspace.applyEdit(edit, metadata),
        executeCommand: (command, ...args) => commands.executeCommand(command, ...args),
        // API commands are not declared to the host, the extension's own are.
        hasCommand: async (command) => apiCommands.has(command) || (await commands.getCommands()).includes(command),
    });

    // Frozen as upstream: assigning `env.language` and the like throws in strict code.
    const env = Object.freeze({
        get machineId(): string {
            return hostEnvironment.machineId;
        },
        get shell(): string {
            return hostEnvironment.shell;
        },
        /** Deviation from upstream: not an install directory (the binary has none) but a cache directory with only VS Code's rg layout. */
        get appRoot(): string {
            return hostEnvironment.appRoot;
        },
        onDidChangeShell: new EventEmitter<string>().event,
        get logLevel(): vscode.LogLevel {
            return logLevels.getWindowLevel();
        },
        onDidChangeLogLevel: onDidChangeLogLevel.event,
        appName: "Diode",
        appHost: "desktop",
        language: UI_LOCALE,
        uriScheme: "diode",
        clipboard: {
            readText: async (): Promise<string> =>
                parseWireClipboardText(await rpc.request("env.clipboard.readText")).text,
            writeText: async (value: string): Promise<void> => {
                await rpc.request("env.clipboard.writeText", { text: value });
            },
        },
        /** `true` even without a graphical environment: the host showed the URL in a message and put it on the clipboard. */
        openExternal: async (target: vscode.Uri): Promise<boolean> =>
            parseWireOpenExternalResult(
                // skipEncoding, as upstream: a plain `toString()` would give the system `?token%3D42` instead of `?token=42`.
                await rpc.request("env.openExternal", { uri: target.toString(true) }),
            ),
        /**
         * Upstream on the desktop without a remote: no tunnel and no web origin to map to, so every uri,
         * `diode:` included, comes back as is (a copy, as `URI.from` of the main side's answer). Only an
         * empty scheme, possible in a plain object, is refused with upstream's message.
         */
        asExternalUri: (target: vscode.Uri): Promise<vscode.Uri> =>
            target.scheme.trim() === ""
                ? Promise.reject(new Error("Invalid scheme - cannot be empty"))
                : Promise.resolve(Uri.from(target)),

        /** One per diode launch: survives an extension host restart. `redhat.java` uses it to tell its own launch from another one. */
        get sessionId(): string {
            return hostEnvironment.sessionId;
        },
        /** Upstream `isNewAppInstall`: less than a day since the first launch; an unreadable date (NaN age) — `false`. */
        get isNewAppInstall(): boolean {
            return Date.now() - new Date(hostEnvironment.firstSessionDate).getTime() < ONE_DAY_MS;
        },
        /** Diode has no portable mode. */
        isAppPortable: false,

        isTelemetryEnabled: false,
        onDidChangeTelemetryEnabled: new EventEmitter<boolean>().event,
        createTelemetryLogger,

        remoteName: undefined,

        // `Web` in the contract means browser access (vscode.dev), not "non-graphical UI".
        uiKind: UIKind.Desktop,
    });

    const { extensions, exportsById, onDidReceiveCatalog } = createExtensionsNamespace(rpc);
    const secrets = createExtensionSecretsFactory(rpc);
    const environmentVariableCollections = new ExtHostEnvironmentVariableCollections(rpc);

    const tasks = createTasksNamespace({
        rpc,
        owner: ctx.owner,
        workspaceFolders: () => workspace.workspaceFolders,
        attachPty: (terminalId, pty) => {
            terminals.attachPty(terminalId, pty);
        },
        onDidReceiveCatalog,
    });

    const namespace = {
        // vscode-languageclient requires a valid semver (^1.91.0); lock-step with extensions/VSCODE_VERSION.
        version: VSCODE_SHIM_VERSION,
        Disposable: DisposableImpl,
        Position,
        Range,
        Selection,
        SelectionRange,
        Color,
        ColorInformation,
        ColorPresentation,
        TextEdit,
        Uri,
        RelativePattern,
        EventEmitter,
        CompletionItem,
        CompletionList,
        CompletionTriggerKind,
        SnippetString,
        InlineCompletionItem,
        InlineCompletionList,
        InlineCompletionTriggerKind,
        EndOfLine,
        TextDocumentSaveReason,
        TextDocumentChangeReason,
        ConfigurationTarget,
        FileChangeType,
        FileType,
        FilePermission,
        FileSystemError,
        CompletionItemKind,
        FoldingRange,
        FoldingRangeKind,
        SemanticTokens,
        SemanticTokensBuilder,
        SemanticTokensEdit,
        SemanticTokensEdits,
        SemanticTokensLegend,
        Location,
        Diagnostic,
        DiagnosticRelatedInformation,
        DiagnosticSeverity,
        DiagnosticTag,
        InputBoxValidationSeverity,
        CodeLens,
        CodeAction,
        CodeActionKind,
        CodeActionTriggerKind,
        DataTransfer,
        DataTransferItem,
        DocumentDropOrPasteEditKind,
        DocumentPasteEdit,
        DocumentPasteTriggerKind,
        DocumentLink,
        DocumentHighlight,
        DocumentHighlightKind,
        InlayHint,
        InlayHintKind,
        LinkedEditingRanges,
        InlineValueText,
        InlineValueVariableLookup,
        InlineValueEvaluatableExpression,
        EvaluatableExpression,
        InlayHintLabelPart,
        SymbolInformation,
        SymbolKind,
        SymbolTag,
        CompletionItemTag,
        CallHierarchyIncomingCall,
        CallHierarchyItem,
        CallHierarchyOutgoingCall,
        TypeHierarchyItem,
        CancellationError,
        CancellationTokenSource,
        ExtensionMode,
        ExtensionKind,
        LogLevel,
        ProgressLocation,
        MarkdownString,
        Hover,
        SignatureHelp,
        SignatureInformation,
        ParameterInformation,
        SignatureHelpTriggerKind,
        WorkspaceEdit,
        SnippetTextEdit: SnippetTextEdit as unknown as typeof vscode.SnippetTextEdit,
        StatusBarAlignment,
        TerminalExitReason,
        TerminalLocation,
        TerminalLink,
        TerminalProfile,
        TerminalShellExecutionCommandLineConfidence,
        EnvironmentVariableMutatorType,
        UIKind,
        ColorThemeKind,
        TextEditorCursorStyle,
        TextEditorLineNumbersStyle,
        TextEditorRevealType,
        TextEditorSelectionChangeKind,
        ThemeColor,
        FileDecoration,
        OverviewRulerLane,
        DecorationRangeBehavior,
        ViewColumn,
        // All seven TabInput*, even the ones never produced: extensions' instanceof cascades need each one.
        TabInputText,
        TabInputTextDiff,
        TabInputCustom,
        TabInputWebview,
        TabInputNotebook,
        TabInputNotebookDiff,
        TabInputTerminal,
        LanguageStatusSeverity,
        window,
        workspace,
        languages,
        commands,
        env: implementsApi<typeof vscode.env>()(env),
        extensions,
        l10n: createL10nNamespace(),
        tasks: implementsApi<typeof vscode.tasks>()(tasks),
        Task,
        TaskScope,
        TaskGroup,
        TaskRevealKind,
        TaskPanelKind,
        ShellExecution,
        ShellQuoting,
        ProcessExecution,
        CustomExecution,
        TreeItem,
        TreeItemCollapsibleState,
        TreeItemCheckboxState,
        ThemeIcon,
        TelemetryTrustedValue,
        // No notebooks, but Claude Code builds `NotebookCellOutputItem.error(...)` at module load.
        NotebookCellOutputItem,
        authentication: createAuthentication(rpc, ctx.owner),
        comments: createCommentsNoop(rpc),
        CommentThreadCollapsibleState,
        CommentMode,
        CommentThreadState,
        debug: createDebugNamespace({
            rpc,
            owner: ctx.owner,
            workspaceFolders: () => workspace.workspaceFolders,
            extensions,
            onDidReceiveCatalog,
            nodeAdapters: nodeDebugAdapters,
        }),
        DebugAdapterExecutable,
        DebugAdapterServer,
        DebugAdapterNamedPipeServer,
        DebugAdapterInlineImplementation,
        DebugConsoleMode,
        DebugConfigurationProviderTriggerKind,
        DebugThread,
        DebugStackFrame,
        Breakpoint,
        SourceBreakpoint,
        FunctionBreakpoint,
        // No language models, but CodeLLDB registers its LM tools in `activate()`.
        lm: createLmNoop(rpc, ctx.owner),
        LanguageModelChatMessageRole,
        LanguageModelChatMessage,
        LanguageModelError,
        LanguageModelChatToolMode,
        LanguageModelToolCallPart,
        LanguageModelToolResultPart,
        LanguageModelTextPart,
        LanguageModelPromptTsxPart,
        LanguageModelToolResult,
        LanguageModelDataPart,
        McpStdioServerDefinition,
        McpHttpServerDefinition,
        tests: testing.tests,
        TestRunProfileKind,
        TestTag,
        TestRunRequest,
        TestMessage,
        TestMessageStackFrame,
        TestCoverageCount,
        FileCoverage,
        StatementCoverage,
        BranchCoverage,
        DeclarationCoverage,
        DocumentSymbol,
        QuickInputButtonLocation,
        QuickInputButtons,
        QuickPickItemKind,
        NotebookCellKind,
        IndentAction,
        SyntaxTokenType,
    };

    return {
        namespace: implementsApi<typeof vscode>()(namespace),
        configStore: ctx.configStore,
        extensionExports: exportsById,
        secrets,
        environmentVariableCollections,
        owner: ctx.owner,
        onDidReceiveCatalog,
    };
}
