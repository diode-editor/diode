import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import type { ILogChannelDescriptor, ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { DEFAULT_WINDOW_LOG_LEVEL, LogLevel } from "../../../../platform/log/common/logLevel.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { pickOne } from "../../../browser/parts/quickinput/quickPickFlow.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";

/** Upstream's order and `LogLevelToLocalizedString` labels. */
const LEVELS: readonly (readonly [LogLevel, string])[] = [
    [LogLevel.Trace, "Trace"],
    [LogLevel.Debug, "Debug"],
    [LogLevel.Info, "Info"],
    [LogLevel.Warn, "Warning"],
    [LogLevel.Error, "Error"],
    [LogLevel.Off, "Off"],
];
const LEVEL_LABELS = new Map(LEVELS);

type LevelItem = QuickPickItem & { readonly level: LogLevel };
type ChannelItem = QuickPickItem & { readonly channel: string };

/** Upstream `getLogLevelEntries`. */
function levelItems(current: LogLevel, checkIcon: string): LevelItem[] {
    return LEVELS.map(([level, label]) => ({
        level,
        label: level === current ? `${checkIcon} ${label}` : label,
        ...(level === DEFAULT_WINDOW_LOG_LEVEL ? { description: "Default" } : {}),
    }));
}

/** The channels by label, each with its level where that is not the window's. */
function channelItems(logService: ILogService, channels: readonly ILogChannelDescriptor[]): ChannelItem[] {
    const windowLevel = logService.getWindowLevel();
    return channels
        .map(({ id, label }) => {
            const level = logService.getLevel(id);
            return { channel: id, label, description: level === windowLevel ? undefined : LEVEL_LABELS.get(level) };
        })
        .sort((a, b) => a.label.localeCompare(b.label));
}

function section<T extends QuickPickItem>(separatorLabel: string, items: readonly T[]): T[] {
    return items.map((item, index) => (index === 0 ? { ...item, separatorLabel } : item));
}

/**
 * Upstream `SetLogLevelAction`: the window level ("All", as `--log <level>`), or the level of one channel in a second
 * list (as `--log <channel>:<level>`). "Set as Default Log Level" is not here.
 */
export const setLogLevelAction: CommandAction = {
    id: "workbench.action.setLogLevel",
    title: "Developer: Set Log Level...",
    shortTitle: "Set Log Level...",
    async run(accessor) {
        const logService = accessor.get(ILogServiceDIToken);
        const quickInput = accessor.get(QuickInputServiceDIToken);
        const checkIcon = accessor.get(ProductIconServiceDIToken).codicon("check");
        const channels = logService.getRegisteredChannels();
        const items: (LevelItem | ChannelItem)[] = [
            ...section("All", levelItems(logService.getWindowLevel(), checkIcon)),
            ...section(
                "Extension Logs",
                channelItems(
                    logService,
                    channels.filter((c) => c.isExtension),
                ),
            ),
            ...section(
                "Logs",
                channelItems(
                    logService,
                    channels.filter((c) => !c.isExtension),
                ),
            ),
        ];
        const picked = await pickOne(quickInput, { placeholder: "Set Log Level", items });
        if (picked === undefined) return;
        if ("level" in picked) {
            logService.setLevel("*", picked.level);
            return;
        }
        const { channel, label } = picked;
        const current = logService.getLevel(channel);
        const levels = levelItems(current, checkIcon);
        const pickedLevel = await pickOne(quickInput, {
            // The leading space is upstream's.
            placeholder: ` ${label}: Select log level`,
            items: levels,
            activeItems: levels.filter(({ level }) => level === current),
        });
        if (pickedLevel !== undefined) logService.setLevel(channel, pickedLevel.level);
    },
};

export const LOGS_ACTIONS: readonly CommandAction[] = [setLogLevelAction];
