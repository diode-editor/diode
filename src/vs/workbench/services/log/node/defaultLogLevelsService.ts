import {
    type IEnvironmentService,
    IEnvironmentServiceDIToken,
} from "../../../../platform/environment/common/environment.ts";
import type { ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { DEFAULT_WINDOW_LOG_LEVEL, type LogLevel } from "../../../../platform/log/common/logLevel.ts";
import { readArgvLogLevels, writeArgvLogLevels } from "../../../../platform/log/node/argvLogLevels.ts";
import type { IDefaultLogLevelsService } from "../common/defaultLogLevels.ts";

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

    public getDefaultLogLevel(extensionId = ""): LogLevel {
        const { window, extensions } = readArgvLogLevels(this.environment.argvResource);
        return extensions.get(extensionId.toLowerCase()) ?? window ?? DEFAULT_WINDOW_LOG_LEVEL;
    }

    public async setDefaultLogLevel(level: LogLevel, extensionId?: string): Promise<void> {
        const file = this.environment.argvResource;
        const previous = this.getDefaultLogLevel(extensionId);
        const saved = readArgvLogLevels(file);
        if (extensionId === undefined) {
            await writeArgvLogLevels(file, { ...saved, window: level });
            if (this.logService.getWindowLevel() === previous) this.logService.setLevel("*", level);
            return;
        }
        const id = extensionId.toLowerCase();
        await writeArgvLogLevels(file, { ...saved, extensions: new Map(saved.extensions).set(id, level) });
        for (const channel of this.logService.getRegisteredChannels()) {
            if (channel.extensionId?.toLowerCase() !== id || this.logService.getLevel(channel.id) !== previous)
                continue;
            this.logService.setLevel(channel.id, level);
        }
    }
}
