import {
    type IEnvironmentService,
    IEnvironmentServiceDIToken,
} from "../../../../platform/environment/common/environment.ts";
import type { ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { DEFAULT_WINDOW_LOG_LEVEL, type LogLevel } from "../../../../platform/log/common/logLevel.ts";
import {
    type IArgvLogLevels,
    readArgvLogLevels,
    writeArgvLogLevels,
} from "../../../../platform/log/node/argvLogLevels.ts";
import type { IDefaultLogLevelsService } from "../common/defaultLogLevels.ts";

function defaultLevel({ window, extensions }: IArgvLogLevels, id: string | undefined): LogLevel {
    // An extension id has a dot, so "undefined" is none of them.
    return extensions.get(String(id)) ?? window ?? DEFAULT_WINDOW_LOG_LEVEL;
}

/**
 * Reads `argv.json` on every call instead of watching it: a level edited by hand is seen as well. Deviation: `--log` is
 * the level of this launch, not a default as upstream, so it can be made the default.
 */
export class DefaultLogLevelsService implements IDefaultLogLevelsService {
    public static dependencies = [IEnvironmentServiceDIToken, ILogServiceDIToken] as const;

    public constructor(
        private readonly environment: Pick<IEnvironmentService, "argvResource">,
        private readonly logService: ILogService,
    ) {}

    public getDefaultLogLevel(extensionId?: string): LogLevel {
        return defaultLevel(readArgvLogLevels(this.environment.argvResource), extensionId?.toLowerCase());
    }

    public async setDefaultLogLevel(level: LogLevel, extensionId?: string): Promise<void> {
        const file = this.environment.argvResource;
        const saved = readArgvLogLevels(file);
        const id = extensionId?.toLowerCase();
        const previous = defaultLevel(saved, id);
        if (id === undefined) {
            await writeArgvLogLevels(file, { ...saved, window: level });
            if (this.logService.getWindowLevel() === previous) this.logService.setLevel("*", level);
            return;
        }
        await writeArgvLogLevels(file, { ...saved, extensions: new Map(saved.extensions).set(id, level) });
        for (const channel of this.logService.getRegisteredChannels()) {
            if (channel.extensionId?.toLowerCase() !== id || this.logService.getLevel(channel.id) !== previous)
                continue;
            this.logService.setLevel(channel.id, level);
        }
    }
}
