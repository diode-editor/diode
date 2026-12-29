import type { ITerminalSurface } from "@tuidom/core/common/iTerminalSurface";

import type { Event } from "../../../../base/common/event.ts";
import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ShellIntegrationAddon } from "../../../../platform/terminal/common/xterm/shellIntegrationAddon.ts";

import type { ITerminalBuffer } from "./terminalBuffer.ts";

export interface ITerminalSessionOptions {
    cols: number;
    rows: number;
    shell?: string;
    /** A string is a Windows command line, taken as is; elsewhere the launch fails (see `launchError`). */
    args?: readonly string[] | string;
    cwd?: string;
    /** Applied over the inherited environment; `null` unsets a variable (`TerminalOptions.env`). */
    env?: Record<string, string | null>;
    /** `true`: the shell environment is exactly `env`, not inherited from the process (`TerminalOptions.strictEnv`). */
    strictEnv?: boolean;
    /** Printed to the emulator before shell output (upstream `initialText`); never sent to the shell. */
    message?: string;
    /** `terminal.integrated.shellIntegration.enabled` at (re)launch; absent — the shell is not injected. */
    shellIntegrationEnabled?: boolean;
    /** `terminal.integrated.shellIntegration.environmentReporting`: the injected shell reports its environment. */
    shellIntegrationEnvironmentReporting?: boolean;
    /** A task terminal (upstream `isFeatureTerminal`): never injected with shell integration. */
    isFeatureTerminal?: boolean;
    /** `TerminalOptions.shellIntegrationNonce`; absent — a fresh one. Kept across relaunches. */
    shellIntegrationNonce?: string;
}

export type ITerminalRelaunchOptions = Omit<ITerminalSessionOptions, "cols" | "rows"> & {
    /** Clear the emulator buffer before the new process (task `presentation.clear`). */
    clear?: boolean;
};

export type ITerminalSession = ITerminalSurface &
    IDisposable & {
        readonly shell: string;
        /** `undefined` when there is no process on our side (extension pty) or it failed to launch. */
        readonly pid: number | undefined;
        /**
         * Upstream `ITerminalLaunchError.message`: why the last (re)launch failed. Such a session reports an exit too
         * (`onExit`), and the code of it means nothing.
         */
        readonly launchError?: string | undefined;
        /**
         * The process has exited — start a new one in the same emulator (upstream `reuseTerminal`). An extension
         * pty ignores the shell fields: the extension attaches the new process.
         */
        relaunch(options: ITerminalRelaunchOptions): void;
        /** The text isn't sent to the process. */
        printMessage(text: string): void;
        /** Indices 0..15; recolors already printed output too. */
        setAnsiColors(ansi: readonly number[]): void;
        /** `terminal.integrated.enableKittyKeyboardProtocol`; off drops the flags a program set. */
        setKittyKeyboardEnabled(enabled: boolean): void;
        /** Key press for "press any key to close" (upstream `waitOnExit`). */
        readonly onDidInputAfterExit: Event<void>;
        /**
         * Upstream `onDidInputData`: input reached the live process — keys, mouse reports, `sendText`. The extension
         * sees it as `terminal.state.isInteractedWith`.
         */
        readonly onDidInput: Event<void>;
        /**
         * Upstream `onLineData`: each output line once complete (the unterminated last one on exit, before
         * `onExit`), wrapped rows joined, without escape sequences. Task problem matchers read it.
         */
        readonly onLineData: Event<string>;
        /** Upstream `onWillData`: raw process output, escape sequences included, before the emulator parses it. */
        readonly onWillData: Event<string>;
        /** Upstream `xterm.onData`: input written through the emulator (keys, mouse reports, replies). */
        readonly onDidWriteData: Event<string>;
        /** Like `write`, but reported as {@link onDidSendText}: text sent by a command or an extension. */
        sendText(text: string): void;
        readonly onDidSendText: Event<string>;
        /** The emulator grid; an extension pty can ask for one smaller than the widget. */
        readonly dimensions: { readonly cols: number; readonly rows: number };
        readonly onDidChangeDimensions: Event<void>;
        /** The emulator buffer for link detection; absent or `undefined` — no links. */
        readonly buffer?: ITerminalBuffer | undefined;
        /**
         * The process's current working directory, else its initial one; `undefined` when there is no process
         * on our side. Relative paths in the output resolve against it (upstream reads it from shell integration).
         */
        getCwd?(): Promise<string | undefined>;
        /**
         * Upstream `ProcessPropertyType.Title`: the process in the foreground changed; its title as the system
         * reports it (a path, or whatever the program made of its command line). Absent when there is no process on
         * our side.
         */
        readonly onDidChangeProcessTitle?: Event<string>;
        /** What shell integration sequences in the output tell (commands, cwd, environment); absent in fakes. */
        readonly shellIntegration?: ShellIntegrationAddon;
    };

export type TerminalSessionFactory = (options: ITerminalSessionOptions) => ITerminalSession;

export const TerminalSessionFactoryDIToken = token<TerminalSessionFactory>("TerminalSessionFactory");

/** The extension owns the process (`window.createTerminal({ pty })`): only the emulator is on our side. */
export interface IExtensionPtySession extends ITerminalSession {
    feed(data: string): void;
    exit(code: number | undefined): void;
    /**
     * Upstream `setOverrideDimensions`: the emulator grid is at least 2 and at most the real size, which `onResize`
     * keeps reporting; 0 leaves the axis at its real size.
     */
    overrideDimensions(cols: number, rows: number): void;
}

export interface IExtensionPtySessionOptions {
    cols: number;
    rows: number;
    /** Terminal name; the session reports it instead of a shell (`shell`). */
    name: string;
    onInput(data: string): void;
    onResize(cols: number, rows: number): void;
    /** `ExtensionTerminalOptions.shellIntegrationNonce`: the pty's sequences carrying it are trusted. */
    shellIntegrationNonce?: string;
}

export type ExtensionPtySessionFactory = (options: IExtensionPtySessionOptions) => IExtensionPtySession;

export const ExtensionPtySessionFactoryDIToken = token<ExtensionPtySessionFactory>("ExtensionPtySessionFactory");
