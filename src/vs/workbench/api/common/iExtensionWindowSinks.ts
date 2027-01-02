import type { IDisposable } from "../../../base/common/lifecycle.ts";

import type {
    IWireInputBoxRequest,
    IWireOpenDialogRequest,
    IWireQuickPickEvent,
    IWireQuickPickItems,
    IWireQuickPickRequest,
    IWireQuickPickUpdate,
    IWireSaveDialogRequest,
    IWireShowMessageRequest,
    IWireStatusBarItem,
    IWireTerminalClosed,
    IWireTerminalCreate,
    IWireTerminalOpened,
    IWireTerminalRef,
    IWireTerminalShellExecutionData,
    IWireTerminalShellExecutionEnd,
    IWireTerminalShellExecutionStart,
    IWireTerminalShellIntegration,
    IWireTerminalShellIntegrationCwd,
    IWireTerminalShellIntegrationEnv,
    IWireValidationMessage,
    WireMarker,
    WireOutputLevel,
    WireProgressLocation,
} from "./wireTypes.ts";

/** Full set of the resource's markers: replaces, does not merge. */
export type DiagnosticsSink = (owner: string, resource: string, markers: readonly WireMarker[]) => void;

export interface IProgressStartOptions {
    readonly title: string;
    readonly location: WireProgressLocation;
    readonly cancellable: boolean;
}

/** `handle` is unique within the subprocess. */
export interface IProgressSink {
    /** `onCancel`: the user pressed Cancel of a `cancellable` progress (upstream `$acceptProgressCanceled`). */
    start(handle: number, options: IProgressStartOptions, onCancel: () => void): void;
    report(handle: number, message?: string, increment?: number): void;
    end(handle: number): void;
}

export interface IOutputSink {
    /** A `{ log: true }` channel was created; it has a log level from then on. */
    registerLog(channel: string, label: string, extensionId: string): void;
    /** A log channel's line, of a level. */
    append(channel: string, label: string, level: WireOutputLevel, value: string): void;
    /** A plain channel's text, as written; `languageId` is its grammar. */
    write(channel: string, label: string, languageId: string, value: string): void;
    /** `languageId`: a plain channel's, the same as its {@link write}. */
    show(channel: string, label: string, languageId?: string): void;
    /** Only a channel this sink created: the window's own channels are not the extension's to clear. */
    clear(channel: string): void;
    /** Closes the Output view only while it is shown with this channel active. */
    hide(channel: string): void;
}

/** `clear`: the subprocess died and its `remove` will never arrive. */
export interface IStatusBarItemSink {
    update(item: IWireStatusBarItem): void;
    remove(handle: number): void;
    clear(): void;
}

/**
 * `cancel(handle)` MUST settle the extension's promise with `undefined`: otherwise
 * the extension's command hangs forever, invisibly.
 */
export interface IQuickInputSink {
    showInputBox(request: IQuickInputBoxRequest): Promise<string | undefined>;
    /** `onDidSelectItem` gets indices into the shown items, as the reply does. */
    showQuickPick(
        request: IWireQuickPickRequest,
        onDidSelectItem: (index: number) => void,
    ): Promise<readonly number[] | undefined>;
    /** For a request sent with `itemsPending`; a late answer to a finished show is ignored. */
    setQuickPickItems(items: IWireQuickPickItems): void;
    cancel(handle: number): void;
    /** The first update of a handle creates the picker, later ones are diffs; actions go to the FIRST update's `emit`. */
    updateQuickPick(update: IWireQuickPickUpdate, emit: (event: IWireQuickPickEvent) => void): void;
    disposeQuickPick(handle: number): void;
}

export interface IFileDialogSink {
    showOpenDialog(request: IWireOpenDialogRequest): Promise<readonly string[] | undefined>;
    showSaveDialog(request: IWireSaveDialogRequest): Promise<string | undefined>;
}

/**
 * Resolves with the button's INDEX in `request.items`. Without buttons, IMMEDIATELY: otherwise
 * `await showErrorMessage(...)` would hang for the toast's lifetime, and an error toast
 * never auto-hides. `cancel(handle)`: the subprocess died, nobody is left to answer.
 */
export interface INotificationSink {
    showMessage(request: INotificationRequest): Promise<number | undefined>;
    cancel(handle: number): void;
}

/** The host mints the address: `show*Message` has no token, and the host must dismiss it when the subprocess dies. */
export interface INotificationRequest extends IWireShowMessageRequest {
    readonly handle: number;
}

/** Validation lives in the extension: the sink calls it across the process boundary; `undefined`: no `validateInput`. */
export interface IQuickInputBoxRequest extends IWireInputBoxRequest {
    readonly validate?: (value: string) => Promise<IWireValidationMessage | null>;
}

/**
 * Upstream `ITerminalProfileService.registerTerminalProfileProvider` as `MainThreadTerminalService` calls it:
 * `create` asks the subprocess for the profile and resolves once its terminal exists.
 */
export interface IExtensionTerminalProfileSink {
    registerProvider(id: string, create: ContributedProfileCreator): IDisposable;
}

/** `cwd` is the folder the person picked; the profile's own one wins. */
export type ContributedProfileCreator = (target: "panel" | "editor", cwd?: string) => Promise<void>;

/** Upstream `ITerminalExternalLinkProvider`'s link: `startIndex`/`length` are string indices on the asked line. */
export interface IExtensionTerminalLink {
    readonly startIndex: number;
    readonly length: number;
    /** The extension's `tooltip`: carried, not drawn. */
    readonly label: string | undefined;
    activate(): void;
}

/** Upstream `ITerminalExternalLinkProvider`; a failure answers no links, never rejects. */
export interface IExtensionTerminalLinkProvider {
    provideLinks(terminalId: number, line: string): Promise<readonly IExtensionTerminalLink[]>;
}

/** Upstream `ITerminalLinkProviderService` as `MainThreadTerminalService` uses it: one provider per subprocess. */
export interface IExtensionTerminalLinkSink {
    registerLinkProvider(provider: IExtensionTerminalLinkProvider): IDisposable;
}

/** Upstream `MainThreadTerminalShellIntegration`: `$shellIntegrationChange` and the rest, in the order they happen. */
export interface IExtensionTerminalShellIntegrationEvents {
    shellIntegrationChanged(event: IWireTerminalShellIntegration): void;
    shellIntegrationCwd(event: IWireTerminalShellIntegrationCwd): void;
    shellIntegrationEnv(event: IWireTerminalShellIntegrationEnv): void;
    shellExecutionStart(event: IWireTerminalShellExecutionStart): void;
    shellExecutionData(event: IWireTerminalShellExecutionData): void;
    shellExecutionEnd(event: IWireTerminalShellExecutionEnd): void;
}

/** Upstream `$acceptTerminal*`. */
export interface IExtensionTerminalEvents extends IExtensionTerminalShellIntegrationEvents {
    opened(terminal: IWireTerminalOpened): void;
    closed(terminal: IWireTerminalClosed): void;
    activeChanged(id: number | null): void;
    /** The pty terminal emulator is attached: time for the extension to call `pty.open(dims)`. */
    ptyStart(id: number, cols: number, rows: number): void;
    /** User typing and `sendText` → `pty.handleInput`. */
    ptyInput(id: number, data: string): void;
    ptyResize(id: number, cols: number, rows: number): void;
    /** Upstream `$acceptTerminalInteraction`: the first input into the instance — keys or `sendText`. */
    interaction(id: number): void;
    /** Upstream `$acceptTerminalTitleChange`. */
    titleChanged(id: number, name: string): void;
}

/** What a new subprocess learns about a terminal whose shell integration is already alive. */
export interface IExtensionTerminalShellIntegrationState {
    readonly integration: IWireTerminalShellIntegration;
    readonly cwd?: IWireTerminalShellIntegrationCwd;
    readonly env?: IWireTerminalShellIntegrationEnv;
}

/** Upstream `_enableShellIntegration`: the change, then what is already known — to a live subprocess or a new one. */
export function sendShellIntegrationState(
    events: Pick<
        IExtensionTerminalShellIntegrationEvents,
        "shellIntegrationChanged" | "shellIntegrationCwd" | "shellIntegrationEnv"
    >,
    { integration, cwd, env }: IExtensionTerminalShellIntegrationState,
): void {
    events.shellIntegrationChanged(integration);
    if (cwd !== undefined) events.shellIntegrationCwd(cwd);
    if (env !== undefined) events.shellIntegrationEnv(env);
}

/**
 * Reports the lifecycle of ALL terminals, including the user's shells, like
 * `MainThreadTerminalService`. The subprocess addresses its own terminal by `extHostId`
 * until it learns the host `id`; the sink remembers both. `reset()`: the subprocess
 * died: its shells live on (as upstream), pty terminals are closed.
 */
export interface IExtensionTerminalSink {
    /** In creation order; seeds a new subprocess. */
    snapshot(): {
        readonly terminals: readonly IWireTerminalOpened[];
        readonly activeId: number | null;
        readonly shellIntegrations: readonly IExtensionTerminalShellIntegrationState[];
    };
    /** Events before subscribing are in {@link snapshot}. */
    subscribe(events: IExtensionTerminalEvents): IDisposable;
    create(request: IWireTerminalCreate): void;
    show(terminal: IWireTerminalRef, preserveFocus: boolean): void;
    hide(terminal: IWireTerminalRef): void;
    sendText(terminal: IWireTerminalRef, text: string, shouldExecute: boolean): void;
    dispose(terminal: IWireTerminalRef): void;
    ptyData(terminal: IWireTerminalRef, data: string): void;
    ptyExit(terminal: IWireTerminalRef, code: number | undefined): void;
    /** The pty's `onDidChangeName`: renames the terminal, over the name it was created with (as upstream). */
    ptyName(terminal: IWireTerminalRef, name: string): void;
    /** The pty's `onDidOverrideDimensions`: a smaller emulator grid; 0 leaves the axis at its real size. */
    ptyOverrideDimensions(terminal: IWireTerminalRef, cols: number, rows: number): void;
    /** Upstream `$executeCommand`: `runCommand` — waits for the prompt, clears it, sends the line with Enter. */
    executeCommand(id: number, commandLine: string): void;
    reset(): void;
}
