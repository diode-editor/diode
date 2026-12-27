import { describe, expect, it } from "vitest";

import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";

describe("LanguageRegistry over builtin manifests: editor config files are JSON with Comments", () => {
    it("config files open as jsonc, as the stock configuration-editing declares", async () => {
        const { languages: registry } = await createBuiltinLanguages();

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
        const { languages: registry } = await createBuiltinLanguages();

        expect(registry.getLanguageIdForResource("/proj/package.json")).toBe("json");
        expect(registry.getLanguageIdForResource("/proj/data.json")).toBe("json");
        expect(registry.getLanguageIdForResource("/proj/a.code-profile")).toBe("json");
    });
});
