import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { DecorationsService } from "../../../services/decorations/common/decorationsService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";

import { EditorDecorations } from "./editorDecorations.ts";
import type { IEditorPane } from "./iEditorPane.ts";

function paneOf(uri: Uri): IEditorPane {
    return {
        uri,
        label: "pane",
        view: new TUIElement(),
        isModified: false,
        readOnly: false,
        getSelectedTexts: () => [],
        onDidChangeState: () => Disposable.None,
        focusEditor: () => undefined,
        dispose: () => undefined,
    };
}

describe("EditorDecorations", () => {
    let service: DecorationsService;
    let configuration: InMemoryConfigurationService;
    let decorations: EditorDecorations;

    beforeEach(() => {
        service = new DecorationsService();
        configuration = createTestConfigurationService();
        decorations = new EditorDecorations("workbench.editor.decorations", {
            decorations: service,
            configuration,
            theme: new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme)),
        });
    });

    afterEach(() => {
        decorations.dispose();
        service.dispose();
    });

    it("only its own settings section redraws the labels", async () => {
        const redraw = vi.fn();
        decorations.onDidChange(redraw);

        await configuration.updateValue("editor.tabSize", 8);
        await configuration.updateValue("explorer.decorations.badges", false);
        expect(redraw).not.toHaveBeenCalled();

        await configuration.updateValue("workbench.editor.decorations.badges", false);
        expect(redraw).toHaveBeenCalledTimes(1);
    });

    it("a propagating decoration below the editor's resource does not reach its label", async () => {
        const parent = Uri.parse("memfs:/archive.zip");
        const child = Uri.parse("memfs:/archive.zip/inner.txt");
        service.registerDecorationsProvider({
            label: "test",
            onDidChange: () => Disposable.None,
            provideDecorations: (uri) =>
                Promise.resolve(uri.toString() === child.toString() ? { letter: "M", bubble: true } : undefined),
        });

        decorations.decorationOf(paneOf(child));
        await vi.waitFor(() => {
            expect(decorations.decorationOf(paneOf(child)).badge).toBe("M");
        });
        // The folder form of the same question does see it.
        expect(service.getDecoration(parent, true)?.badge).toBe("●");

        expect(decorations.decorationOf(paneOf(parent)).badge).toBeUndefined();
    });
});
