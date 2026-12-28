import { type CommandAction, registerAction } from "../vs/platform/actions/common/commandAction.ts";
import { MenuRegistry } from "../vs/platform/actions/common/menuRegistry.ts";
import { CommandRegistry } from "../vs/platform/commands/common/commandRegistry.ts";
import { ContextKeyServiceDIToken } from "../vs/platform/contextkey/common/contextKeyService.ts";
import type { ServiceAccessor } from "../vs/platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../vs/platform/keybinding/common/keybindingRegistry.ts";
import { NULL_LOGGER } from "../vs/platform/log/common/nullLogService.ts";
import { menuItemsOfAction } from "../vs/workbench/browser/actions/menuContributions.ts";
import { QuickInputServiceDIToken } from "../vs/workbench/browser/parts/quickinput/quickInputService.ts";
import { CommandsQuickAccessProvider } from "../vs/workbench/contrib/quickaccess/browser/commandsQuickAccessProvider.ts";
import { TestProfileServiceDIToken } from "../vs/workbench/contrib/testing/common/testProfileService.ts";
import { TestServiceDIToken } from "../vs/workbench/contrib/testing/common/testService.ts";

import { createQuickPickApp } from "./quickPickApp.ts";
import { makeTestingServices } from "./testingServices.ts";

/** One testing command: the controllers as the subprocess registers them, the palette and the picker of the app. */
export function createTestingPaletteApp(action: CommandAction) {
    const { adapter, tests, profiles, contextKeys } = makeTestingServices();
    const { quickInput, rows, press } = createQuickPickApp();
    const services = new Map<unknown, unknown>([
        [TestServiceDIToken, tests],
        [TestProfileServiceDIToken, profiles],
        [ContextKeyServiceDIToken, contextKeys],
        [QuickInputServiceDIToken, quickInput],
    ]);
    const failures: string[] = [];
    const commands = new CommandRegistry({ ...NULL_LOGGER, error: (message) => failures.push(message) });
    const keybindings = new KeybindingRegistry();
    const accessor = { get: (token: unknown) => services.get(token) } as unknown as ServiceAccessor;
    registerAction(commands, keybindings, accessor, action);
    const menus = new MenuRegistry(commands, keybindings, contextKeys, menuItemsOfAction(action));
    const palette = new CommandsQuickAccessProvider(commands, keybindings, contextKeys, menus, {
        getActiveEditor: () => null,
    });
    const configured: string[] = [];
    const register = (controllerId: string, label: string): void => {
        adapter.registerController(
            { controllerId, label, canRefresh: false },
            {
                expandTest: () => Promise.resolve(),
                refreshTests: () => Promise.resolve(),
                runTests: () => Promise.resolve([]),
                cancelTestRun: () => undefined,
                configureRunProfile: (profileId) => configured.push(`${controllerId}/${profileId}`),
                setDefaultRunProfiles: () => undefined,
            },
        );
    };
    return {
        adapter,
        profiles,
        /** The command with an argument, as a menu runs it. */
        execute: (arg?: unknown) => commands.execute(action.id, arg),
        configured,
        /** The commands that failed: the registry logs them. */
        failures,
        register,
        rows,
        paletteLabels: () => palette.getItems(`>${action.shortTitle}`).map((item) => item.label),
        /** Picks the command in the palette. */
        open: (): void => {
            palette.getItems(`>${action.shortTitle}`)[0].accept?.();
        },
        press,
    };
}
