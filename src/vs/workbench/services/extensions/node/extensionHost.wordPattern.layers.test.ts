import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";
import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";

const FIXTURE = extensionFixture("test.wordPatternLayers", "wordPatternLayers.cjs");
const CSS = "a{font-size: 1px}";

/** Several configurations of one language, as an extension sees them. */
describe("ExtensionHost — wordPattern of overlapping language configurations (subprocess)", () => {
    let harness: IExtensionHarness;
    let css: string;

    beforeEach(async () => {
        const { languages, configurations } = await createBuiltinLanguages();
        await configurations.ensureLoaded("css");
        harness = await createExtensionTestHarness({
            initialFile: { name: "open.css", content: CSS },
            extensions: [FIXTURE],
            languageService: languages,
            languageConfigurations: configurations,
            editorLanguageConfigurations: configurations,
        });
        css = harness.writeFile("other.css", CSS);
        await settle();
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const execute = (id: string, ...args: unknown[]): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(`test.layers.${id}`, ...args));

    const expectWord = async (path: string, word: string): Promise<void> => {
        await vi.waitFor(async () => {
            expect(await execute("at", path, 0, 6)).toBe(word);
        }, 5000);
        await settle();
        expect(await execute("at", path, 0, 6)).toBe(word);
    };

    it("[api:LanguageConfiguration.wordPattern] a configuration without a pattern keeps the file's", async () => {
        await execute("set", "comments", "css");
        await expectWord(css, "font-size");
        await execute("unset", "comments");
        await expectWord(css, "font-size");
    });

    it("[api:LanguageConfiguration.wordPattern] the later of two patterns wins, disposing it brings back the earlier", async () => {
        await execute("set", "first", "css", "[a-z]+");
        await execute("set", "second", "css", "[a-z{]+");
        await expectWord(css, "a{font");
        await execute("unset", "second");
        await expectWord(css, "font");
        await execute("unset", "first");
        await expectWord(css, "font-size");
    });

    it("[api:LanguageConfiguration.wordPattern] disposing the earlier of two patterns leaves the later", async () => {
        await execute("set", "first", "css", "[a-z]+");
        await execute("set", "second", "css", "[a-z{]+");
        await execute("unset", "first");
        await expectWord(css, "a{font");
    });

    it("[api:LanguageConfiguration.wordPattern] a language with no pattern of its own goes back to the default word", async () => {
        const text = harness.writeFile("other.txt", CSS);
        await expectWord(text, "font");
        await execute("set", "text", "plaintext", "[a-z-]+");
        await expectWord(text, "font-size");
        await execute("unset", "text");
        await expectWord(text, "font");
    });
});
