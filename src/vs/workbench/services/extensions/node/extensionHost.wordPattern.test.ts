import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";
import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";

const FIXTURE = extensionFixture("test.wordPattern", "wordPattern.cjs");
const CSS = "a{font-size: 1px}";

/** `wordPattern` of the builtin packs' `language-configuration.json`, down to the extension. */
describe("ExtensionHost — the word of the language (subprocess)", () => {
    let harness: IExtensionHarness;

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
        await settle();
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const execute = (id: string, ...args: unknown[]): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(`test.word.${id}`, ...args));

    it("[api:TextDocument.getWordRangeAtPosition] the word of CSS has the hyphen, already in activate()", async () => {
        expect(await execute("atActivation")).toBe("font-size");
    });

    it("[api:TextDocument.getWordRangeAtPosition] a document opened without an editor brings its language", async () => {
        const less = harness.writeFile("closed.less", CSS);
        await execute("at", less, 0, 6);
        await settle();
        expect(await execute("at", less, 0, 6)).toBe("font-size");
    });

    it("[api:LanguageConfiguration.wordPattern] the extension's pattern wins, dispose brings back the file's", async () => {
        const css = harness.writeFile("other.css", CSS);
        await execute("set", "css", "[a-z]+");
        await settle();
        expect(await execute("at", css, 0, 6)).toBe("font");
        await execute("unset");
        await settle();
        expect(await execute("at", css, 0, 6)).toBe("font-size");
    });
});
