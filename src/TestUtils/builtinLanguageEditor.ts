import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeAll, expect } from "vitest";

import { createDevAssetAccess } from "../vs/base/node/assets/createDefaultAssetAccess.ts";
import { createCursorSelection } from "../vs/editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../vs/editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../vs/editor/common/languages/iLanguageService.ts";
import {
    TokenizationRegistry,
    TokenizationRegistryDIToken,
} from "../vs/editor/common/languages/tokenizationRegistry.ts";
import { scanBuiltinExtensions } from "../vs/platform/extensions/common/extensionScanner.ts";
import { ExtensionTokenizationContributor } from "../vs/workbench/services/extensions/common/extensionTokenizationContributor.ts";
import type { LanguageConfigurationService } from "../vs/workbench/services/language/common/languageConfigurationService.ts";

import { createAppTestHarness, type IAppHarness } from "./AppTestHarness.ts";
import { createBuiltinLanguages } from "./builtinLanguages.ts";
import { createTempWorkspace, type ITempWorkspace } from "./TempWorkspace.ts";
import { createTestConfigurationService } from "./testConfigurationService.ts";

export interface IBuiltinLanguageEditor {
    /** Opens the file in a fresh app; `|` in `text` is the caret. The previous app is disposed. */
    open(file: string, text: string, settings?: Readonly<Record<string, unknown>>): IAppHarness;
    configurations(): LanguageConfigurationService;
}

/** The whole app with real grammars and configurations of the builtin packs. Call it inside `describe`. */
export function useBuiltinLanguageEditor(languageIds: readonly string[]): IBuiltinLanguageEditor {
    let builtin: Awaited<ReturnType<typeof createBuiltinLanguages>>;
    const tokenization = new TokenizationRegistry();
    let opened: { readonly h: IAppHarness; readonly ws: ITempWorkspace } | undefined;

    const close = (): void => {
        opened?.h.dispose();
        opened?.ws.dispose();
        opened = undefined;
    };

    beforeAll(async () => {
        const assets = createDevAssetAccess();
        builtin = await createBuiltinLanguages();
        const extensions = await scanBuiltinExtensions(assets, "Extensions/builtin/");
        const contributor = new ExtensionTokenizationContributor(assets, extensions, tokenization);
        contributor.apply();
        for (const language of languageIds) {
            await tokenization.load(language);
            await builtin.configurations.ensureLoaded(language);
        }
        return () => {
            contributor.dispose();
        };
    });

    afterEach(close);

    return {
        configurations: () => builtin.configurations,
        open: (file, text, settings) => {
            close();
            const before = text.slice(0, text.indexOf("|")).split("\n");
            const line = before.length - 1;
            const ws = createTempWorkspace({ prefix: "diode-builtin-", files: { [file]: text.replace("|", "") } });
            const h = createAppTestHarness({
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
            opened = { h, ws };
            h.activeEditor().viewState.selections = [createCursorSelection(line, before[line].length)];
            return h;
        },
    };
}

/** The document, checked to be in the frame as it is. */
export function shownText(h: IAppHarness): string {
    h.testApp.render();
    const text = h.activeEditor().getText();
    // An indent guide may stand in the leading whitespace.
    const shown = h.testApp.backend.screenToString().replaceAll("▏", " ");
    text.split("\n").forEach((line, i) => {
        expect(shown).toContain(` ${String(i + 1)}   ${line}`);
    });
    return text;
}
