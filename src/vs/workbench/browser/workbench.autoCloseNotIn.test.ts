import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createBuiltinLanguages } from "../../../TestUtils/builtinLanguages.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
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
describe("notIn of auto-closing pairs in the builtin languages", () => {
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
        for (const language of ["javascript", "python", "makefile"]) {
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

    /** `|` in `text` is the caret; returns the caret's row of the frame after typing. */
    function rowAfterTyping(file: string, text: string, typed: string): string {
        const before = text.slice(0, text.indexOf("|")).split("\n");
        const line = before.length - 1;
        ws = createTempWorkspace({ prefix: "diode-not-in-", files: { [file]: text.replace("|", "") } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(80, 24),
            openFile: ws.path(file),
            focusEditor: true,
            containerOverrides: (container) => {
                container.bind(LanguageServiceDIToken, () => builtin.languages);
                container.bind(LanguageConfigurationServiceDIToken, () => builtin.configurations);
                container.bind(TokenizationRegistryDIToken, () => tokenization);
            },
        });
        h.activeEditor().viewState.selections = [createCursorSelection(line, before[line].length)];
        typeText(h.testApp, typed);
        h.testApp.render();
        const documentRow = h.activeEditor().getText().split("\n")[line];
        expect(h.testApp.backend.screenToString()).toContain(documentRow);
        return documentRow;
    }

    it.each([
        ["a template string", "const a = `it |`;", "'", "const a = `it '`;"],
        ["code inside a template string", "const a = `it ${b + |}`;", "'", "const a = `it ${b + ''}`;"],
        ["a comment", "// see |", "`", "// see `"],
        ["an empty line of a block comment", "/*\n|\n*/", "'", "'"],
        ["a comment, for a pair without notIn", "// see |", "(", "// see ()"],
        ["code", "const a = |;", "'", "const a = '';"],
        ["code after a word", "html|", "`", "html``"],
        ["a string typed key by key", "|", `a = "it 'is`, `a = "it 'is"`],
    ])("JavaScript: %s", (_where, text, typed, expected) => {
        expect(rowAfterTyping("a.js", text, typed)).toBe(expected);
    });

    it.each([
        ["a string", 'a = "it |"', "'", `a = "it '"`],
        ["a comment", "# see |", "'", "# see '"],
        ["a comment, for a pair excluded only from strings", "# see |", '"', '# see ""'],
        ["the third quote of a docstring", "|", '"""', '"""'],
        ["code", "a = |", "'", "a = ''"],
        ["a prefixed string", "a = f|", "'", "a = f''"],
    ])("Python: %s", (_where, text, typed, expected) => {
        expect(rowAfterTyping("a.py", text, typed)).toBe(expected);
    });

    // `contributes.grammars[].tokenTypes` of the stock packs turns these scopes into code (`other`),
    // although their names contain `string`.
    it.each([
        ["right after `${` of a template string", "a.js", "const a = `it ${|}`;", "'", "const a = `it ${''}`;"],
        ["a template string typed key by key", "a.js", "|", "a = `it ${'b", "a = `it ${'b'}`"],
        ["a make function call", "Makefile", "A = $(shell echo |)", "'", "A = $(shell echo '')"],
    ])("tokenTypes of the grammar contribution: %s", (_where, file, text, typed, expected) => {
        expect(rowAfterTyping(file, text, typed)).toBe(expected);
    });
});
