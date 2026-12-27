import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createBuiltinLanguages } from "../../../TestUtils/builtinLanguages.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { createDevAssetAccess } from "../../base/node/assets/createDefaultAssetAccess.ts";
import { createCursorSelection } from "../../editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../editor/common/languages/iLanguageService.ts";
import {
    TokenizationRegistry,
    TokenizationRegistryDIToken,
} from "../../editor/common/languages/tokenizationRegistry.ts";
import { scanBuiltinExtensions } from "../../platform/extensions/common/extensionScanner.ts";
import { ExtensionTokenizationContributor } from "../services/extensions/common/extensionTokenizationContributor.ts";

/** Real grammars and language configurations of the builtin packs, down to the frame. */
describe("auto-indent on Enter in the builtin languages", () => {
    let builtin: Awaited<ReturnType<typeof createBuiltinLanguages>>;
    const tokenization = new TokenizationRegistry();
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeAll(async () => {
        const assets = createDevAssetAccess();
        builtin = await createBuiltinLanguages();
        const extensions = await scanBuiltinExtensions(assets, "Extensions/builtin/");
        const contributor = new ExtensionTokenizationContributor(assets, extensions, tokenization);
        contributor.apply();
        for (const language of ["lua", "ruby", "javascript", "php"]) {
            await tokenization.load(language);
            await builtin.configurations.ensureLoaded(language);
        }
        return () => {
            contributor.dispose();
        };
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    /** `|` in `text` is the caret. */
    function open(file: string, text: string, settings: Record<string, unknown> = {}): void {
        const before = text.slice(0, text.indexOf("|")).split("\n");
        const line = before.length - 1;
        ws = createTempWorkspace({ prefix: "diode-auto-indent-", files: { [file]: text.replace("|", "") } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(80, 24),
            openFile: ws.path(file),
            focusEditor: true,
            configurationService: createTestConfigurationService(settings),
            containerOverrides: (container) => {
                container.bind(LanguageServiceDIToken, () => builtin.languages);
                container.bind(LanguageConfigurationServiceDIToken, () => builtin.configurations);
                container.bind(TokenizationRegistryDIToken, () => tokenization);
            },
        });
        h.activeEditor().viewState.selections = [createCursorSelection(line, before[line].length)];
    }

    /** The line typed after Enter, as the frame shows it. */
    function typedAfterEnter(): string {
        h.testApp.sendKey("Enter");
        typeText(h.testApp, "x");
        h.testApp.render();
        const editor = h.activeEditor();
        const row = editor.getText().split("\n")[editor.viewState.selections[0].active.line];
        expect(h.testApp.backend.screenToString()).toContain(` ${row}`);
        return row;
    }

    it.each([
        ["Lua: after `then`", "a.lua", "if x then|", "    x"],
        ["Lua: a commented `then`", "a.lua", "-- if x then|", "x"],
        ["Lua: after a plain statement of a block", "a.lua", "if x then\n    y = 1|", "    x"],
        ["Ruby: after `def`", "a.rb", "def foo|", "    x"],
        ["JavaScript: after an `if` without braces", "a.js", "if (a)|", "    x"],
        ["JavaScript: a bracket in a string", "a.js", "const a = 'b {'|", "x"],
        ["JavaScript: a doc comment goes on", "a.js", "/**\n * a|\n */", " * x"],
        ["PHP: a bracket in a string", "a.php", "<?php\n$a = '{';|", "x"],
    ])("%s", (_name, file, text, expected) => {
        open(file, text);
        expect(typedAfterEnter()).toBe(expected);
    });

    it.each([
        ["none", "x", "x"],
        ["keep", "    x", "    x"],
        ["brackets", "    x", "        x"],
        ["advanced", "    x", "        x"],
        ["full", "        x", "        x"],
    ])("editor.autoIndent: %s", (autoIndent, afterThen, afterBracket) => {
        open("a.lua", "    if x then|", { "editor.autoIndent": autoIndent });
        expect(typedAfterEnter()).toBe(afterThen);
        h.dispose();
        ws.dispose();
        open("a.lua", "    a = {|", { "editor.autoIndent": autoIndent });
        expect(typedAfterEnter()).toBe(afterBracket);
    });

    it("the setting of the language beats the plain one", () => {
        open("a.lua", "    if x then|", { "editor.autoIndent": "none", "[lua]": { "editor.autoIndent": "full" } });
        expect(typedAfterEnter()).toBe("        x");
    });

    it("Insert Line Below follows the same rules, wherever the caret is", async () => {
        open("a.lua", "if| x then\nend");
        await h.commands.execute("editor.action.insertLineAfter");
        expect(h.activeEditor().getText()).toBe("if x then\n    \nend");
    });

    it("[api:LanguageConfiguration.indentationRules] a layer of an extension replaces the rules of the file", () => {
        const layer = builtin.configurations.register("lua", {
            indentationRules: { increaseIndentPattern: { pattern: "GO$", flags: "i" }, decreaseIndentPattern: "^x" },
        });
        try {
            open("a.lua", "go|");
            expect(typedAfterEnter()).toBe("    x");
        } finally {
            layer.dispose();
        }
    });
});
