import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import type { ILogChannelDescriptor, ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { LogLevel } from "../../../../platform/log/common/logLevel.ts";
import {
    type IProductIconService,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { pickOne } from "../../../browser/parts/quickinput/quickPickFlow.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import { DefaultLogLevelsServiceDIToken } from "../../../services/log/common/defaultLogLevels.ts";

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
type ChannelItem = QuickPickItem & { readonly channel: ILogChannelDescriptor };

interface ILevelItemsOptions {
    readonly current: LogLevel;
    readonly defaultLevel: LogLevel;
    /** Only the window and the extensions have defaults to set, diode's own channels do not. */
    readonly canSetDefault: boolean;
    readonly icons: IProductIconService;
}

/** Upstream `getLogLevelEntries`. */
function levelItems({ current, defaultLevel, canSetDefault, icons }: ILevelItemsOptions): LevelItem[] {
    const buttons = [{ id: 0, label: icons.codicon("check-all"), tooltip: "Set as Default Log Level" }];
    return LEVELS.map(([level, label]) => ({
        level,
        label: level === current ? `${icons.codicon("check")} ${label}` : label,
        ...(level === defaultLevel ? { description: "Default" } : canSetDefault ? { buttons } : {}),
    }));
}

/** The channels by label, each with its level where that is not the window's. */
function channelItems(logService: ILogService, channels: readonly ILogChannelDescriptor[]): ChannelItem[] {
    const windowLevel = logService.getWindowLevel();
    return channels
        .map((channel) => {
            const level = logService.getLevel(channel.id);
            return {
                channel,
                label: channel.label,
                description: level === windowLevel ? undefined : LEVEL_LABELS.get(level),
            };
        })
        .sort((a, b) => a.label.localeCompare(b.label));
}

function section<T extends QuickPickItem>(separatorLabel: string, items: readonly T[]): T[] {
    return items.map((item, index) => (index === 0 ? { ...item, separatorLabel } : item));
}

/**
 * Upstream `SetLogLevelAction`: the window level ("All", as `--log <level>`), or the level of one channel in a second
 * list (as `--log <channel>:<level>`). A level's button makes it the default one, of the window or of the channel's extension.
 */
export const setLogLevelAction: CommandAction = {
    id: "workbench.action.setLogLevel",
    title: "Developer: Set Log Level...",
    shortTitle: "Set Log Level...",
    async run(accessor) {
        const logService = accessor.get(ILogServiceDIToken);
        const quickInput = accessor.get(QuickInputServiceDIToken);
        const defaultLevels = accessor.get(DefaultLogLevelsServiceDIToken);
        const icons = accessor.get(ProductIconServiceDIToken);
        const channels = logService.getRegisteredChannels();
        const items: (LevelItem | ChannelItem)[] = [
            ...section(
                "All",
                levelItems({
                    current: logService.getWindowLevel(),
                    defaultLevel: defaultLevels.getDefaultLogLevel(),
                    canSetDefault: true,
                    icons,
                }),
            ),
            ...section(
                "Extension Logs",
                channelItems(
                    logService,
                    channels.filter((c) => c.extensionId !== undefined),
                ),
            ),
            ...section(
                "Logs",
                channelItems(
                    logService,
                    channels.filter((c) => c.extensionId === undefined),
                ),
            ),
        ];
        const picked = await pickOne(quickInput, { placeholder: "Set Log Level", items }, (item) =>
            // Only the levels have a button.
            defaultLevels.setDefaultLogLevel((item as LevelItem).level),
        );
        if (picked === undefined) return;
        if ("level" in picked) {
            logService.setLevel("*", picked.level);
            return;
        }
        const { id, label, extensionId } = picked.channel;
        const current = logService.getLevel(id);
        const levels = levelItems({
            current,
            defaultLevel: defaultLevels.getDefaultLogLevel(extensionId),
            canSetDefault: extensionId !== undefined,
            icons,
        });
        const pickedLevel = await pickOne(
            quickInput,
            {
                // The leading space is upstream's.
                placeholder: ` ${label}: Select log level`,
                items: levels,
                activeItems: levels.filter(({ level }) => level === current),
            },
            ({ level }) => defaultLevels.setDefaultLogLevel(level, extensionId),
        );
        if (pickedLevel !== undefined) logService.setLevel(id, pickedLevel.level);
    },
};

export const LOGS_ACTIONS: readonly CommandAction[] = [setLogLevelAction];
