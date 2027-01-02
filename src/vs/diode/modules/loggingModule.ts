import type { ContainerModule } from "../../platform/instantiation/common/diContainer.ts";
import type { ILogService } from "../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { NULL_LOG_SERVICE } from "../../platform/log/common/nullLogService.ts";
import { RingBufferSink } from "../../platform/log/common/ringBufferSink.ts";
import { DefaultLogLevelsServiceDIToken } from "../../workbench/services/log/common/defaultLogLevels.ts";
import { DefaultLogLevelsService } from "../../workbench/services/log/node/defaultLogLevelsService.ts";
import type { ILogHistory } from "../../workbench/services/output/common/output.ts";
import { LogHistoryDIToken } from "../../workbench/services/output/common/output.ts";

export interface LoggingModuleContext {
    logService: ILogService;
    /** Attached to `LogService` before the UI is up, otherwise early channels would be lost. */
    logHistory: ILogHistory;
}

export const loggingModule: ContainerModule<LoggingModuleContext> = (container, { logService, logHistory }) => {
    container.bind(ILogServiceDIToken, () => logService);
    container.bind(LogHistoryDIToken, () => logHistory);
    container.bind(DefaultLogLevelsServiceDIToken, DefaultLogLevelsService);
};

export const loggingModuleDefault: ContainerModule = (container) => {
    loggingModule(container, { logService: NULL_LOG_SERVICE, logHistory: new RingBufferSink() });
};
