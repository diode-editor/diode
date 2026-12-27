import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../../../editor/common/languages/iLanguageService.ts";

/** The builtin `make` extension declares `lineComment: { comment: "#", noIndent: true }`. */
describe("Toggle Line Comment in a Makefile with the builtin make extension", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-comment-make-", files: { Makefile: "all:\n\techo ok\n" } });
        const { languages, configurations } = await createBuiltinLanguages();
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(80, 24),
            openFile: ws.path("Makefile"),
            focusEditor: true,
            containerOverrides: (container) => {
                container.bind(LanguageServiceDIToken, () => languages);
                container.bind(LanguageConfigurationServiceDIToken, () => configurations);
            },
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function recipeRow(): string {
        h.testApp.render();
        const row = h.testApp.backend
            .screenToString()
            .split("\n")
            .find((line) => line.includes("echo ok"));
        return row ?? "";
    }

    it("Ctrl+/ on a recipe puts # in column 0 before the tab, the second Ctrl+/ removes it", async () => {
        h.activeEditor().viewState.selections = [createCursorSelection(1, 3)];
        const before = recipeRow();
        const textColumn = before.indexOf("echo ok") - 4;

        h.testApp.sendKey("Ctrl+/");
        await vi.waitFor(() => {
            expect(recipeRow()[textColumn]).toBe("#");
        });
        expect(h.activeEditor().getText()).toBe("all:\n# \techo ok\n");

        h.testApp.sendKey("Ctrl+/");
        await vi.waitFor(() => {
            expect(recipeRow()).toBe(before);
        });
        expect(h.activeEditor().getText()).toBe("all:\n\techo ok\n");
    });
});
