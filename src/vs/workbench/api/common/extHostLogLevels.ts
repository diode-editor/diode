import type * as vscode from "vscode";

import { EventEmitter, LogLevel } from "./vscodeTypes.ts";
import type { IWireEnvInitialize } from "./wireTypes.ts";

/** Upstream `ExtHostLoggerService`: the window's level, the levels set for single output channels and the extensions' default ones. */
export class ExtHostLogLevels {
    private window: LogLevel = LogLevel.Info;
    /** `null` is a channel set to follow the window. */
    private readonly channels = new Map<string, LogLevel | null>();
    private readonly extensions = new Map<string, LogLevel>();
    private readonly onDidChangeEmitter = new EventEmitter<void>();
    /** Some level may have changed; the getters already answer the new ones. */
    public readonly onDidChange: vscode.Event<void> = this.onDidChangeEmitter.event;

    /** What the host knows at spawn, before the first activation. */
    public initialize(seed: Pick<IWireEnvInitialize, "logLevel" | "channelLogLevels" | "extensionLogLevels">): void {
        this.window = seed.logLevel;
        for (const { channel, logLevel } of seed.channelLogLevels) this.channels.set(channel, logLevel);
        for (const { extensionId, logLevel } of seed.extensionLogLevels) this.extensions.set(extensionId, logLevel);
    }

    public setWindowLevel(level: LogLevel): void {
        this.window = level;
        this.onDidChangeEmitter.fire();
    }

    /** As upstream, a level equal to the window's is not kept: the channel follows the window again. */
    public setChannelLevel(channel: string, level: LogLevel): void {
        this.channels.set(channel, level === this.window ? null : level);
        this.onDidChangeEmitter.fire();
    }

    public getWindowLevel(): LogLevel {
        return this.window;
    }

    public getChannelLevel(channel: string, extensionId: string): LogLevel {
        const own = this.channels.get(channel);
        const level = own === undefined ? this.extensions.get(extensionId.toLowerCase()) : own;
        return level ?? this.window;
    }
}
