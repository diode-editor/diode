import { Event } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";

import type { ILogger } from "./iLogger.ts";
import type {
    IExtensionLogLevel,
    ILogChannelDescriptor,
    ILoggerOptions,
    ILogService,
    ILogSink,
    IOwnChannelLevel,
    LogEntry,
} from "./iLogService.ts";
import { LogLevel } from "./logLevel.ts";

const NOOP_DISPOSABLE: IDisposable = {
    /* v8 ignore start -- null-object stub: the no-op disposable returned by addSink/onDidAppend is never disposed in tests */
    dispose: () => {
        /* no-op */
    },
    /* v8 ignore stop */
};

export const NULL_LOGGER: ILogger = {
    trace: () => {
        /* no-op */
    },
    debug: () => {
        /* no-op */
    },
    info: () => {
        /* no-op */
    },
    warn: () => {
        /* no-op */
    },
    error: () => {
        /* no-op */
    },
    isEnabled: () => false,
};

export const NULL_LOG_SERVICE: ILogService = {
    createLogger(_channel: string, _options?: ILoggerOptions): ILogger {
        return NULL_LOGGER;
    },
    getRegisteredChannels(): readonly ILogChannelDescriptor[] {
        return [];
    },
    onDidRegisterChannel(_listener: (descriptor: ILogChannelDescriptor) => void): IDisposable {
        return NOOP_DISPOSABLE;
    },
    /* v8 ignore start -- null-object stub: the setters are no-ops and are never invoked in tests */
    setLevel(_channelOrWildcard: string, _level: LogLevel): void {
        /* no-op */
    },
    setExtensionLevel(_extensionId: string, _level: LogLevel): void {
        /* no-op */
    },
    /* v8 ignore stop */
    getLevel(_channel: string): LogLevel {
        return LogLevel.Off;
    },
    getWindowLevel(): LogLevel {
        return LogLevel.Off;
    },
    onDidChangeWindowLevel: Event.None,
    getChannelLevels(): readonly IOwnChannelLevel[] {
        return [];
    },
    onDidChangeChannelLevel: Event.None,
    getExtensionLevels(): readonly IExtensionLogLevel[] {
        return [];
    },
    addSink(_sink: ILogSink): IDisposable {
        return NOOP_DISPOSABLE;
    },
    onDidAppend(_listener: (entry: LogEntry) => void): IDisposable {
        return NOOP_DISPOSABLE;
    },
};
