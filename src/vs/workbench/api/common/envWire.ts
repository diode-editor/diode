import { LogLevel } from "./vscodeTypes.ts";
import type {
    IWireChannelLogLevel,
    IWireEnvInitialize,
    IWireEnvLogLevel,
    IWireExtensionLogLevel,
} from "./wireTypes.ts";

// The `env.*` seeds are parsed only in the extension host: out of `wireTypes.ts`, which the main bundle shares.

/** A non-string becomes an empty string, like upstream's "unknown". */
export function parseWireEnvInitialize(raw: unknown): IWireEnvInitialize {
    const { machineId, shell, appRoot, logLevel, channelLogLevels, extensionLogLevels, sessionId, firstSessionDate } = (
        typeof raw === "object" && raw !== null ? raw : {}
    ) as {
        machineId?: unknown;
        shell?: unknown;
        appRoot?: unknown;
        logLevel?: unknown;
        channelLogLevels?: unknown;
        extensionLogLevels?: unknown;
        sessionId?: unknown;
        firstSessionDate?: unknown;
    };
    return {
        machineId: asString(machineId),
        shell: asString(shell),
        appRoot: asString(appRoot),
        logLevel: parseApiLogLevel(logLevel),
        channelLogLevels: parseList(channelLogLevels, parseChannelLogLevel),
        extensionLogLevels: parseList(extensionLogLevels, parseExtensionLogLevel),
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

/** Entries without an owner are dropped. */
function parseList<T>(raw: unknown, parse: (entry: Record<string, unknown>) => T | undefined): T[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry: unknown) => parse((entry ?? {}) as Record<string, unknown>) ?? []);
}

function parseChannelLogLevel({ channel, logLevel }: Record<string, unknown>): IWireChannelLogLevel | undefined {
    if (typeof channel !== "string") return undefined;
    return { channel, logLevel: logLevel === null ? null : parseApiLogLevel(logLevel) };
}

function parseExtensionLogLevel(entry: Record<string, unknown>): IWireExtensionLogLevel | undefined {
    const { extensionId, logLevel } = entry;
    return typeof extensionId === "string" ? { extensionId, logLevel: parseApiLogLevel(logLevel) } : undefined;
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
