import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { LogLevel } from "../../../../platform/log/common/logLevel.ts";

/** Upstream `IDefaultLogLevelsService`: the levels the next launches start with, kept in `argv.json`. */
export interface IDefaultLogLevelsService {
    /** Of an extension's channels (its own default, otherwise the window's) or, without an id, of the window. */
    getDefaultLogLevel(extensionId?: string): LogLevel;
    /** Also applies at once where the current level is the previous default. */
    setDefaultLogLevel(level: LogLevel, extensionId?: string): Promise<void>;
}

// Stryker disable next-line StringLiteral: the string is only a debug label of the token
export const DefaultLogLevelsServiceDIToken = token<IDefaultLogLevelsService>("DefaultLogLevelsService");
