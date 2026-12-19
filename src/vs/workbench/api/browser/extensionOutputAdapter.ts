import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type { ILogService } from "../../../platform/log/common/iLogService.ts";
import { type IProductIconService, NERD_FONT_ICONS } from "../../../platform/theme/common/productIconService.ts";
import type { IOutputChannelRegistry } from "../../services/output/common/output.ts";
import type { OutputService } from "../../services/output/common/outputService.ts";
import type { IOutputSink } from "../common/iExtensionWindowSinks.ts";
import type { WireOutputLevel } from "../common/wireTypes.ts";

/** The Output view where it lives: the panel or wherever it was moved. */
export interface IOutputViewControl {
    open(): void;
    isShown(): boolean;
    close(): void;
}

/**
 * The channel name is a label (`Output: Show <name>`, a selector item), so `$(name)` in it is substituted.
 * The content is a log where `$(…)` may be shell substitution: leave it alone.
 */
export class ExtensionOutputAdapter implements IOutputSink {
    private readonly loggers = new Map<string, ILogger>();

    public constructor(
        private readonly registry: IOutputChannelRegistry,
        private readonly logService: ILogService,
        private readonly outputService: OutputService,
        private readonly view: IOutputViewControl,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
    ) {}

    public append(channel: string, label: string, level: WireOutputLevel, value: string): void {
        this.loggerFor(channel, label)[level](value);
    }

    public show(channel: string, label: string): void {
        // show may arrive before the first line, so the channel is registered here too.
        this.loggerFor(channel, label);
        this.view.open();
        this.outputService.showChannel(channel);
    }

    public clear(channel: string): void {
        if (this.loggers.has(channel)) this.outputService.clearChannel(channel);
    }

    /** Upstream `MainThreadOutputService.$close`. */
    public hide(channel: string): void {
        if (this.view.isShown() && this.outputService.getActiveChannelId() === channel) this.view.close();
    }

    private loggerFor(channel: string, label: string): ILogger {
        let logger = this.loggers.get(channel);
        if (logger === undefined) {
            this.registry.registerChannel({ id: channel, label: this.icons.renderCodicons(label) });
            logger = this.logService.createLogger(channel);
            this.loggers.set(channel, logger);
        }
        return logger;
    }
}
