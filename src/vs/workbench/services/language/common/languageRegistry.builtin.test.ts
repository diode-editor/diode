import { describe, expect, it } from "vitest";

import { createDevAssetAccess } from "../../../../base/node/assets/createDefaultAssetAccess.ts";
import { scanExtensions } from "../../../../platform/extensions/common/extensionScanner.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";

import { LanguageRegistry } from "./languageRegistry.ts";

const SILENT_LOGGER: ILogger = {
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    isEnabled: () => false,
};

async function createBuiltinRegistry(): Promise<LanguageRegistry> {
    const registry = new LanguageRegistry();
    for (const ext of await scanExtensions(createDevAssetAccess(), "Extensions/builtin/", {}, SILENT_LOGGER)) {
        registry.register(ext);
    }
    return registry;
}

describe("LanguageRegistry over builtin manifests: editor config files are JSON with Comments", () => {
    it("config files open as jsonc, as the stock configuration-editing declares", async () => {
        const registry = await createBuiltinRegistry();

        for (const file of [
            "/home/u/.diode/user-data/User/settings.json",
            "/home/u/.diode/user-data/User/profiles/p1/settings.json",
            "/home/u/.diode/user-data/User/keybindings.json",
            "/proj/.diode/settings.json",
            "/proj/foo/launch.json",
            "/proj/.diode/tasks.json",
            "/proj/.vscode/settings.json",
            "/proj/.vscode/extensions.json",
            "/proj/.vscode/mcp.json",
            "/proj/.devcontainer/devcontainer.json",
            "/proj/.devcontainer.json",
            "/proj/web.code-workspace",
            "/ext/language-configuration.json",
            "/ext/themes/dark-color-theme.json",
            "/ext/icons/my-icon-theme.json",
        ]) {
            expect(registry.getLanguageIdForResource(file), file).toBe("jsonc");
        }
        expect(registry.getLanguageDisplayName("jsonc")).toBe("JSON with Comments");
    });

    it("other .json files keep json; a .code-profile is json", async () => {
        const registry = await createBuiltinRegistry();

        expect(registry.getLanguageIdForResource("/proj/package.json")).toBe("json");
        expect(registry.getLanguageIdForResource("/proj/data.json")).toBe("json");
        expect(registry.getLanguageIdForResource("/proj/a.code-profile")).toBe("json");
    });
});
