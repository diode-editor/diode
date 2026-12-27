import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../../../editor/common/languages/iLanguageService.ts";
import type { LanguageConfigurationService } from "../../../services/language/common/languageConfigurationService.ts";

import { commentLineAction } from "./commentActions.ts";

/**
 * An extension calls `languages.setLanguageConfiguration` when it activates, usually after the file of its
 * language is open and the language's own configuration file is loaded.
 */
describe("Toggle Line Comment with a configuration set by an extension after the language is loaded", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let configurations: LanguageConfigurationService;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-comment-layer-", files: { "a.py": "\tfoo\n" } });
        const builtin = await createBuiltinLanguages();
        configurations = builtin.configurations;
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(80, 24),
            openFile: ws.path("a.py"),
            focusEditor: true,
            containerOverrides: (container) => {
                container.bind(LanguageServiceDIToken, () => builtin.languages);
                container.bind(LanguageConfigurationServiceDIToken, () => configurations);
            },
        });
        await configurations.ensureLoaded("python");
        h.activeEditor().viewState.selections = [createCursorSelection(0, 2)];
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function toggle(): Promise<string> {
        await h.commands.execute(commentLineAction.id);
        return h.activeEditor().getText();
    }

    it("the object form with noIndent puts the extension's marker at column 0 and takes it off", async () => {
        configurations.register("python", { comments: { lineComment: { comment: "@@", noIndent: true } } });
        expect(await toggle()).toBe("@@ \tfoo\n");
        expect(await toggle()).toBe("\tfoo\n");
    });

    it("the string form replaces the marker of the file", async () => {
        configurations.register("python", { comments: { lineComment: "@@" } });
        expect(await toggle()).toBe("\t@@ foo\n");
    });

    it("a removed layer brings the marker of the file back", async () => {
        configurations.register("python", { comments: { lineComment: "@@" } }).dispose();
        expect(await toggle()).toBe("\t# foo\n");
    });
});
