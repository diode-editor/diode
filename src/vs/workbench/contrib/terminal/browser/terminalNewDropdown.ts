import { basename } from "node:path";

import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { joinMenuGroups } from "../../../../platform/actions/common/menuRegistry.ts";
import { type MenuService, MenuServiceDIToken } from "../../../../platform/actions/common/menuService.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { TitleActionDropdown } from "../../../browser/parts/views/titleMenuEntries.ts";
import { type DefaultShellResolver, DefaultShellResolverDIToken } from "../common/defaultShell.ts";
import type { IExtensionTerminalProfile } from "../common/terminalExtensionPoints.ts";

import { type TerminalProfileService, TerminalProfileServiceDIToken } from "./terminalProfileService.ts";

export const NEW_TERMINAL_COMMAND_ID = "workbench.action.terminal.new";
export const NEW_WITH_PROFILE_COMMAND_ID = "workbench.action.terminal.newWithProfile";

export const TerminalNewDropdownDIToken = token<TerminalNewDropdown>("TerminalNewDropdown");

/**
 * Upstream `getTerminalActionBarArgs`: the menu of the arrow at the "+" of the TERMINAL title. Read on every opening,
 * so it follows the contributed profiles. Not here, as we have neither splits nor windows: New Terminal Window, Split
 * Terminal, Split Terminal with Profile.
 */
export class TerminalNewDropdown {
    public static dependencies = [
        MenuServiceDIToken,
        CommandRegistryDIToken,
        TerminalProfileServiceDIToken,
        DefaultShellResolverDIToken,
    ] as const;

    public constructor(
        private readonly menus: MenuService,
        private readonly commands: CommandRegistry,
        private readonly profiles: TerminalProfileService,
        private readonly defaultShell: DefaultShellResolver,
    ) {}

    /** A `TitleActionDropdown`: only New Terminal has one. */
    public readonly forCommand: TitleActionDropdown = (commandId) =>
        commandId === NEW_TERMINAL_COMMAND_ID ? () => this.entries() : undefined;

    private entries(): MenuEntry[] {
        // The profiles go between New Terminal (the first group) and the configure and task items.
        const [create, ...rest] = this.menus.getEntryGroups(MenuId.TerminalNewDropdownContext);
        const contributed = this.profiles.contributedProfiles;
        const ai = contributed.filter(isAiProfile).map((profile) => this.contributedEntry(profile));
        const others = contributed.filter((profile) => !isAiProfile(profile));
        const shell = basename(this.defaultShell());
        return joinMenuGroups([
            create,
            ...(ai.length === 0 ? [] : [{ entries: ai }]),
            {
                entries: [
                    this.profileEntry(`${shell} (Default)`, { profileName: shell }),
                    ...others.map((profile) => this.contributedEntry(profile)),
                ],
            },
            ...rest,
        ]);
    }

    private contributedEntry({ extensionIdentifier, id, title }: IExtensionTerminalProfile): MenuEntry {
        return this.profileEntry(title, { config: { extensionIdentifier, id } });
    }

    private profileEntry(label: string, args: unknown): MenuEntry {
        return {
            label,
            onSelect: () => {
                this.commands.execute(NEW_WITH_PROFILE_COMMAND_ID, args);
            },
        };
    }
}

/** Upstream `isAiContributedProfile`: these come first, in a group of their own. */
function isAiProfile({ extensionIdentifier, title }: IExtensionTerminalProfile): boolean {
    return (
        ["github.copilot-chat", "anthropic.claude-code"].includes(extensionIdentifier.toLowerCase()) ||
        /copilot|claude/iu.test(title)
    );
}
