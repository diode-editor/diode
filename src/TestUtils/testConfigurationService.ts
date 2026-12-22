import { ConfigurationRegistry } from "../vs/platform/configuration/common/configurationRegistry.ts";
import {
    type IInMemoryFolderSettings,
    InMemoryConfigurationService,
} from "../vs/platform/configuration/common/inMemoryConfigurationService.ts";
import { CONFIGURATION_CONTRIBUTIONS } from "../vs/workbench/common/configuration/configurationContributions.ts";

/**
 * `settings` is the user's settings.json (dotted keys); invalid values fall back to the schema default. `folders` make
 * it a `.code-workspace` window with their settings files.
 */
export function createTestConfigurationService(
    settings: Readonly<Record<string, unknown>> = {},
    folders?: readonly IInMemoryFolderSettings[],
): InMemoryConfigurationService {
    const registry = new ConfigurationRegistry(CONFIGURATION_CONTRIBUTIONS);
    return new InMemoryConfigurationService(registry, settings, folders && {}, folders);
}

/** Ctrl+Shift keys are gated on an extended tier, which only an explicit setting turns on (#1049). */
export const EXTENDED_TIER_SETTINGS: Readonly<Record<string, unknown>> = { "terminal.tier": "csi-u" };
