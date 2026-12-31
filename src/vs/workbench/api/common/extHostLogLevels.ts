import type * as vscode from "vscode";

import { EventEmitter, LogLevel } from "./vscodeTypes.ts";
import type { IWireChannelLogLevel } from "./wireTypes.ts";

/** Upstream `ExtHostLoggerService`: the window's level and the levels set for single output channels. */
export class ExtHostLogLevels {
    private window: LogLevel = LogLevel.Info;
    private readonly channels = new Map<string, LogLevel>();
    private readonly onDidChangeEmitter = new EventEmitter<void>();
    /** Some level may have changed; the getters already answer the new ones. */
    public readonly onDidChange: vscode.Event<void> = this.onDidChangeEmitter.event;

    /** What the host knows at spawn, before the first activation. */
    public initialize(windowLevel: LogLevel, channels: readonly IWireChannelLogLevel[]): void {
        this.window = windowLevel;
        for (const { channel, logLevel } of channels) this.channels.set(channel, logLevel);
    }

    public setWindowLevel(level: LogLevel): void {
        this.window = level;
        this.onDidChangeEmitter.fire();
    }

    /** As upstream, a level equal to the window's is not kept: the channel follows the window again. */
    public setChannelLevel(channel: string, level: LogLevel): void {
        if (level === this.window) this.channels.delete(channel);
        else this.channels.set(channel, level);
        this.onDidChangeEmitter.fire();
    }

    public getWindowLevel(): LogLevel {
        return this.window;
    }

    public getChannelLevel(channel: string): LogLevel {
        return this.channels.get(channel) ?? this.window;
    }
}
