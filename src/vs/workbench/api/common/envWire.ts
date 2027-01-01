import { LogLevel } from "./vscodeTypes.ts";
import type { IWireChannelLogLevel, IWireEnvInitialize, IWireEnvLogLevel } from "./wireTypes.ts";

// The `env.*` seeds are parsed only in the extension host: out of `wireTypes.ts`, which the main bundle shares.

/** A non-string becomes an empty string, like upstream's "unknown". */
export function parseWireEnvInitialize(raw: unknown): IWireEnvInitialize {
    const { machineId, shell, appRoot, logLevel, channelLogLevels, sessionId, firstSessionDate } = (
        typeof raw === "object" && raw !== null ? raw : {}
    ) as {
        machineId?: unknown;
        shell?: unknown;
        appRoot?: unknown;
        logLevel?: unknown;
        channelLogLevels?: unknown;
        sessionId?: unknown;
        firstSessionDate?: unknown;
    };
    return {
        machineId: asString(machineId),
        shell: asString(shell),
        appRoot: asString(appRoot),
        logLevel: parseApiLogLevel(logLevel),
        channelLogLevels: Array.isArray(channelLogLevels)
            ? channelLogLevels.map(parseWireEnvLogLevel).filter(isChannelLogLevel)
            : [],
        sessionId: asString(sessionId),
        firstSessionDate: asString(firstSessionDate),
    };
}

function asString(raw: unknown): string {
    return typeof raw === "string" ? raw : "";
}

export function parseWireEnvLogLevel(raw: unknown): IWireEnvLogLevel {
    const { logLevel, channel } = (typeof raw === "object" && raw !== null ? raw : {}) as {
        logLevel?: unknown;
        channel?: unknown;
    };
    return { logLevel: parseApiLogLevel(logLevel), ...(typeof channel === "string" ? { channel } : {}) };
}

function isChannelLogLevel(level: IWireEnvLogLevel): level is IWireChannelLogLevel {
    return level.channel !== undefined;
}

const API_LOG_LEVELS: ReadonlySet<unknown> = new Set([
    LogLevel.Off,
    LogLevel.Trace,
    LogLevel.Debug,
    LogLevel.Info,
    LogLevel.Warning,
    LogLevel.Error,
]);

/** Anything but an API `LogLevel` (Off 0 … Error 5) becomes upstream's default, Info. */
function parseApiLogLevel(raw: unknown): LogLevel {
    return API_LOG_LEVELS.has(raw) ? (raw as LogLevel) : LogLevel.Info;
}
