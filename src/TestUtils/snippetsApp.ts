import { expect, vi } from "vitest";

import { LanguageServiceDIToken } from "../vs/editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../vs/platform/extensions/common/iExtension.ts";
import type { TextEditorPane } from "../vs/workbench/browser/parts/editor/textEditorPane.ts";
import { SnippetsServiceDIToken } from "../vs/workbench/contrib/snippets/browser/snippetsService.ts";
import { LanguageRegistry } from "../vs/workbench/services/language/common/languageRegistry.ts";
import type { TextFileModel } from "../vs/workbench/services/textfile/common/textFileModel.ts";

import { createAppTestHarness, type IAppHarness } from "./AppTestHarness.ts";
import { makeLogger } from "./configurationLayersFixture.ts";
import { typeText } from "./domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "./TempWorkspace.ts";

export interface ISnippetsApp {
    readonly harness: IAppHarness;
    pane(): TextEditorPane<TextFileModel>;
    screen(): string;
    /** Runs the palette command titled `title`, found by `query`, and waits for its snippet picker. */
    openSnippetPicker(query: string, title: string): Promise<void>;
    dispose(): void;
}

const LANGUAGES: IExtension = {
    id: "test.languages",
    location: "languages/",
    isBuiltin: true,
    manifest: {
        name: "languages",
        displayName: "Languages",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: {
            languages: [
                { id: "markdown", aliases: ["Markdown"], extensions: [".md"] },
                { id: "json", extensions: [".json"] },
            ],
        },
    },
};

/**
 * The app with `text` in `file`, focused, and an extension whose `contributes.snippets` serve each language its file
 * of `snippets` (language id → the file's JSON).
 */
export function startSnippetsApp(options: {
    readonly text: string;
    readonly file?: string;
    readonly snippets: Readonly<Record<string, unknown>>;
}): ISnippetsApp {
    const file = options.file ?? "file.txt";
    const workspace: ITempWorkspace = createTempWorkspace({
        prefix: "diode-snippets-",
        files: { [file]: options.text },
    });
    const harness = createAppTestHarness({
        workspaceFolder: workspace.dir,
        openFile: workspace.path(file),
        focusEditor: true,
        containerOverrides: (container) => {
            const languages = new LanguageRegistry();
            languages.register(LANGUAGES);
            container.bind(LanguageServiceDIToken, () => languages);
        },
    });
    const entries = Object.keys(options.snippets).map((language) =>
        language === "" ? { path: "./global.code-snippets" } : { language, path: `./${language}.code-snippets` },
    );
    const extension: IExtension = {
        ...LANGUAGES,
        id: "test.snippets",
        location: "snippets/",
        manifest: {
            ...LANGUAGES.manifest,
            name: "snippets",
            displayName: "Test Snippets",
            contributes: { snippets: entries },
        },
    };
    harness.container.get(SnippetsServiceDIToken).registerExtensionSnippets(
        [extension],
        (location) => {
            const name = location.slice("snippets/".length, -".code-snippets".length);
            return Promise.resolve(JSON.stringify(options.snippets[name === "global" ? "" : name]));
        },
        makeLogger(),
    );
    harness.workbench.focusEditor();
    harness.testApp.render();
    const screen = (): string => {
        harness.testApp.render();
        return harness.testApp.backend.screenToString();
    };
    return {
        harness,
        pane: () => harness.activeEditor() as TextEditorPane<TextFileModel>,
        screen,
        async openSnippetPicker(query, title) {
            harness.testApp.sendKey("Ctrl+Shift+P");
            typeText(harness.testApp, query);
            await vi.waitFor(() => {
                expect(screen()).toContain(title);
            });
            harness.testApp.sendKey("Enter");
            await vi.waitFor(() => {
                expect(screen()).toContain("Select a snippet");
            });
        },
        dispose() {
            harness.dispose();
            workspace.dispose();
        },
    };
}
