import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type { ILogService } from "../../../platform/log/common/iLogService.ts";
import { type IProductIconService, NERD_FONT_ICONS } from "../../../platform/theme/common/productIconService.ts";
import type { ViewsService } from "../../browser/parts/views/viewsService.ts";
import { type IOutputChannelRegistry, OUTPUT_VIEW_ID } from "../../services/output/common/output.ts";
import type { OutputService } from "../../services/output/common/outputService.ts";
import type { IOutputSink } from "../common/iExtensionWindowSinks.ts";
import type { WireOutputLevel } from "../common/wireTypes.ts";

/**
 * The channel name is a label (`Output: Show <name>`, a selector item), so `$(name)` in it is substituted.
 * The content is a log where `$(…)` may be shell substitution: leave it alone.
 */
export class ExtensionOutputAdapter implements IOutputSink {
    private readonly channels = new Set<string>();
    private readonly loggers = new Map<string, ILogger>();

    public constructor(
        private readonly registry: IOutputChannelRegistry,
        private readonly logService: ILogService,
        private readonly outputService: OutputService,
        private readonly views: Pick<ViewsService, "openView" | "isViewShown" | "closeView">,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
    ) {}

    /** Upstream `$createLogger`: the channel is offered in Output and in Developer: Set Log Level... before its first line. */
    public registerLog(channel: string, label: string): void {
        this.channels.add(channel);
        const options = { label: this.icons.renderCodicons(label), isExtension: true };
        this.loggers.set(channel, this.logService.createLogger(channel, options));
    }

    public append(channel: string, label: string, level: WireOutputLevel, value: string): void {
        this.loggerFor(channel, label)[level](value);
    }

    public write(channel: string, label: string, languageId: string, value: string): void {
        this.register(channel, label, languageId);
        this.outputService.appendText(channel, value);
    }

    public show(channel: string, label: string, languageId?: string): void {
        // show may arrive before the first line, so the channel is registered here too.
        this.register(channel, label, languageId);
        this.views.openView(OUTPUT_VIEW_ID);
        this.outputService.showChannel(channel);
    }

    public clear(channel: string): void {
        if (this.channels.has(channel)) this.outputService.clearChannel(channel);
    }

    /** Upstream `MainThreadOutputService.$close`. */
    public hide(channel: string): void {
        if (this.views.isViewShown(OUTPUT_VIEW_ID) && this.outputService.getActiveChannelId() === channel) {
            this.views.closeView(OUTPUT_VIEW_ID);
        }
    }

    private register(channel: string, label: string, languageId: string | undefined): void {
        // Stryker disable next-line ConditionalExpression: the registry ignores a repeat registration, so the mutant is equivalent; the check only spares rendering the label on every write
        if (this.channels.has(channel)) return;
        this.channels.add(channel);
        this.registry.registerChannel({ id: channel, label: this.icons.renderCodicons(label), languageId });
    }

    private loggerFor(channel: string, label: string): ILogger {
        this.register(channel, label, undefined);
        let logger = this.loggers.get(channel);
        if (logger === undefined) {
            logger = this.logService.createLogger(channel);
            this.loggers.set(channel, logger);
        }
        return logger;
    }
}
