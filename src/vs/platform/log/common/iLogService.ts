import type { Event } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";

import type { ILogger } from "./iLogger.ts";
import type { LogLevel } from "./logLevel.ts";

export interface LogEntry {
    /** Unix epoch milliseconds. */
    readonly timestamp: number;
    readonly channel: string;
    readonly level: LogLevel;
    readonly message: string;
    readonly args: readonly unknown[];
}

export interface ILogSink {
    append(entry: LogEntry): void;
    dispose(): void;
}

export interface ILoggerOptions {
    /** Label in the Output selector; without it the channel shows under its raw id once first written to. */
    readonly label?: string;
    /**
     * The extension whose log channel it is, as upstream: without a level of its own it takes the extension's default one
     * ({@link ILogService.setExtensionLevel}) or follows the window level, not the rules of its dotted parents, so that
     * a level of "extensions" stays with diode's own channels.
     */
    readonly extensionId?: string;
}

export interface ILogChannelDescriptor {
    readonly id: string;
    readonly label: string;
    /** See {@link ILoggerOptions.extensionId}. */
    readonly extensionId?: string;
}

export interface IChannelLogLevel {
    readonly channel: string;
    readonly level: LogLevel;
}

export interface IOwnChannelLevel {
    readonly channel: string;
    /** `undefined`: set to the window's level, so it follows the window whatever its extension's default level is. */
    readonly level: LogLevel | undefined;
}

export interface IExtensionLogLevel {
    /** Lowercased. */
    readonly extensionId: string;
    readonly level: LogLevel;
}

/** A channel's level cascades by dots: `a.b.c` → `a.b` → `a` → `*`. */
export interface ILogService {
    /** The channel label is registered by the first call that passes one. */
    createLogger(channel: string, options?: ILoggerOptions): ILogger;
    /** In registration order. */
    getRegisteredChannels(): readonly ILogChannelDescriptor[];
    onDidRegisterChannel(listener: (descriptor: ILogChannelDescriptor) => void): IDisposable;
    /**
     * Upstream `ILoggerService.setLogLevel`: `*` is the window level and leaves the channels' own levels alone; a
     * channel level equal to the window's is not kept, the channel follows the window again (so of several levels set
     * at once `*` goes first).
     */
    setLevel(channelOrWildcard: string, level: LogLevel): void;
    getLevel(channel: string): LogLevel;
    /**
     * Upstream `ILoggerService.getLogLevel()`: the window's level that extensions see as `env.logLevel`. It is the `*`
     * rule (`--log <level>`, `--verbose`, Developer: Set Log Level), otherwise upstream's Info; our own channels
     * default to Trace instead, see {@link getLevel}.
     */
    getWindowLevel(): LogLevel;
    /** Fires with the new {@link getWindowLevel} only when it actually changes. */
    readonly onDidChangeWindowLevel: Event<LogLevel>;
    /** The levels set for single channels. */
    getChannelLevels(): readonly IOwnChannelLevel[];
    /** Every {@link setLevel} of a channel; a level equal to {@link getWindowLevel} means it follows the window. */
    readonly onDidChangeChannelLevel: Event<IChannelLogLevel>;
    /** Upstream `extensionLogLevel`, fixed at startup: the level of the extension's channels that have none of their own. */
    setExtensionLevel(extensionId: string, level: LogLevel): void;
    getExtensionLevels(): readonly IExtensionLogLevel[];
    addSink(sink: ILogSink): IDisposable;
    onDidAppend(listener: (entry: LogEntry) => void): IDisposable;
}
