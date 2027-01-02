import { Emitter } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";

import type { ILogger } from "./iLogger.ts";
import type {
    IChannelLogLevel,
    IExtensionLogLevel,
    ILogChannelDescriptor,
    ILoggerOptions,
    ILogService,
    ILogSink,
    IOwnChannelLevel,
    LogEntry,
} from "./iLogService.ts";
import { DEFAULT_WINDOW_LOG_LEVEL, LogLevel } from "./logLevel.ts";

const WILDCARD = "*";
const DEFAULT_LEVEL: LogLevel = LogLevel.Trace;
/** The rule of a channel set to the window's level: it follows the window from then on, unlike one without a rule. */
const FOLLOWS_WINDOW = "window";

/** A logger caches its channel level until `setLevel`, which bumps the version so the logger re-resolves. */
export class LogService implements ILogService {
    private readonly sinks: ILogSink[] = [];
    private readonly levels = new Map<string, LogLevel | typeof FOLLOWS_WINDOW>();
    // A listener error is swallowed rather than sent to onUnexpectedError: in production that
    // writes to this same log, giving an "error → log → listener" recursion.
    private readonly onDidAppendEmitter = new Emitter<LogEntry>({ onListenerError: () => undefined });
    public readonly onDidAppend = this.onDidAppendEmitter.event;
    private readonly channels = new Map<string, ILogChannelDescriptor>();
    private readonly onDidRegisterChannelEmitter = new Emitter<ILogChannelDescriptor>();
    public readonly onDidRegisterChannel = this.onDidRegisterChannelEmitter.event;
    private readonly onDidChangeWindowLevelEmitter = new Emitter<LogLevel>();
    public readonly onDidChangeWindowLevel = this.onDidChangeWindowLevelEmitter.event;
    private readonly onDidChangeChannelLevelEmitter = new Emitter<IChannelLogLevel>();
    public readonly onDidChangeChannelLevel = this.onDidChangeChannelLevelEmitter.event;
    private readonly extensionLevels = new Map<string, LogLevel>();
    private windowLevel: LogLevel | undefined;
    private version = 0;

    public createLogger(channel: string, options?: ILoggerOptions): ILogger {
        if (options?.label !== undefined && !this.channels.has(channel)) {
            const descriptor = { id: channel, label: options.label, extensionId: options.extensionId };
            this.channels.set(channel, descriptor);
            this.onDidRegisterChannelEmitter.fire(descriptor);
        }
        return new ChannelLogger(this, channel);
    }

    public getRegisteredChannels(): readonly ILogChannelDescriptor[] {
        return [...this.channels.values()];
    }

    public setLevel(channelOrWildcard: string, level: LogLevel): void {
        const windowLevel = this.getWindowLevel();
        this.version++;
        if (channelOrWildcard === WILDCARD) {
            this.windowLevel = level;
            if (level !== windowLevel) this.onDidChangeWindowLevelEmitter.fire(level);
            return;
        }
        this.levels.set(channelOrWildcard, level === windowLevel ? FOLLOWS_WINDOW : level);
        this.onDidChangeChannelLevelEmitter.fire({ channel: channelOrWildcard, level });
    }

    public getWindowLevel(): LogLevel {
        return this.windowLevel ?? DEFAULT_WINDOW_LOG_LEVEL;
    }

    public getChannelLevels(): readonly IOwnChannelLevel[] {
        return [...this.levels].map(([channel, level]) => ({
            channel,
            level: level === FOLLOWS_WINDOW ? undefined : level,
        }));
    }

    public setExtensionLevel(extensionId: string, level: LogLevel): void {
        this.extensionLevels.set(extensionId.toLowerCase(), level);
    }

    public getExtensionLevels(): readonly IExtensionLogLevel[] {
        return [...this.extensionLevels].map(([extensionId, level]) => ({ extensionId, level }));
    }

    public getLevel(channel: string): LogLevel {
        const extensionId = this.channels.get(channel)?.extensionId;
        const rule =
            extensionId === undefined
                ? this.nearestRule(channel)
                : (this.levels.get(channel) ?? this.extensionLevels.get(extensionId.toLowerCase()) ?? FOLLOWS_WINDOW);
        if (rule === FOLLOWS_WINDOW) return this.getWindowLevel();
        return rule ?? this.windowLevel ?? DEFAULT_LEVEL;
    }

    /** The rule of the channel itself, otherwise of its closest dotted parent. */
    private nearestRule(channel: string): LogLevel | typeof FOLLOWS_WINDOW | undefined {
        const own = this.levels.get(channel);
        if (own !== undefined) return own;
        const dot = channel.lastIndexOf(".");
        return dot === -1 ? undefined : this.nearestRule(channel.slice(0, dot));
    }

    public addSink(sink: ILogSink): IDisposable {
        this.sinks.push(sink);
        return {
            dispose: (): void => {
                const i = this.sinks.indexOf(sink);
                if (i >= 0) this.sinks.splice(i, 1);
            },
        };
    }

    /** Called by a logger after level filtering; one failing sink doesn't break the others. */
    public append(entry: LogEntry): void {
        for (const sink of this.sinks) {
            try {
                sink.append(entry);
            } catch {
                // sinks must not crash the process
            }
        }
        this.onDidAppendEmitter.fire(entry);
    }

    public get configVersion(): number {
        return this.version;
    }
}

class ChannelLogger implements ILogger {
    private readonly service: LogService;
    private readonly channel: string;
    private cachedLevel: LogLevel = LogLevel.Off;
    private cachedVersion = -1;

    public constructor(service: LogService, channel: string) {
        this.service = service;
        this.channel = channel;
    }

    public isEnabled(level: LogLevel): boolean {
        if (level === LogLevel.Off) return false;
        const configured = this.resolveLevel();
        if (configured === LogLevel.Off) return false;
        return level >= configured;
    }

    public trace(message: string, ...args: unknown[]): void {
        this.emit(LogLevel.Trace, message, args);
    }

    public debug(message: string, ...args: unknown[]): void {
        this.emit(LogLevel.Debug, message, args);
    }

    public info(message: string, ...args: unknown[]): void {
        this.emit(LogLevel.Info, message, args);
    }

    public warn(message: string, ...args: unknown[]): void {
        this.emit(LogLevel.Warn, message, args);
    }

    public error(message: string, ...args: unknown[]): void {
        this.emit(LogLevel.Error, message, args);
    }

    private emit(level: LogLevel, message: string, args: unknown[]): void {
        if (!this.isEnabled(level)) return;
        this.service.append({
            timestamp: Date.now(),
            channel: this.channel,
            level,
            message,
            args,
        });
    }

    private resolveLevel(): LogLevel {
        const v = this.service.configVersion;
        if (v !== this.cachedVersion) {
            this.cachedLevel = this.service.getLevel(this.channel);
            this.cachedVersion = v;
        }
        return this.cachedLevel;
    }
}
