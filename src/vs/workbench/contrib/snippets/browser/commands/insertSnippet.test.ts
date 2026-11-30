import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../../TestUtils/AppTestHarness.ts";
import { makeLogger } from "../../../../../../TestUtils/configurationLayersFixture.ts";
import { typeText } from "../../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../../TestUtils/snippetPane.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../../TestUtils/TempWorkspace.ts";
import { createSelection } from "../../../../../editor/common/core/iSelection.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import { SnippetController2 } from "../../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { ContextKeyServiceDIToken } from "../../../../../platform/contextkey/common/contextKeyService.ts";
import type { IExtension } from "../../../../../platform/extensions/common/iExtension.ts";
import { UserKeybindingsDIToken } from "../../../../../platform/keybinding/common/userKeybindings.ts";
import type { TextEditorPane } from "../../../../browser/parts/editor/textEditorPane.ts";
import { LanguageRegistry } from "../../../../services/language/common/languageRegistry.ts";
import type { TextFileModel } from "../../../../services/textfile/common/textFileModel.ts";
import { SnippetsServiceDIToken } from "../snippetsService.ts";

const PLAIN = JSON.stringify({
    "For Loop": {
        prefix: "for",
        body: ["for (${1:i} = 0; $1 < ${2:n}; $1++) {", "\t$0", "}"],
        description: "For Loop",
    },
    "Region Start": { prefix: "#region", body: "#region $0", description: "Folding Region Start" },
    "No Prefix": { body: "no prefix $0", description: "Only by name" },
});
const MARKDOWN = JSON.stringify({ Bold: { prefix: "bold", body: "**$1**$0" } });
const OTHER = JSON.stringify({ Shrug: { prefix: "shrug", body: "¯\\\\_(ツ)_/¯" } });

function extension(id: string, displayName: string, contributes: IExtension["manifest"]["contributes"]): IExtension {
    return {
        id: `test.${id}`,
        location: `${id}/`,
        isBuiltin: true,
        manifest: {
            name: id,
            displayName,
            publisher: "test",
            version: "1.0.0",
            engines: { vscode: "*" },
            contributes,
        },
    };
}

const EXTENSIONS = [
    extension("plain", "Plain Snippets", {
        snippets: [
            { language: "plaintext", path: "./plain.code-snippets" },
            { language: "markdown", path: "./markdown.code-snippets" },
        ],
    }),
    extension("other", "Other Snippets", { snippets: [{ language: "plaintext", path: "./other.code-snippets" }] }),
];

const LANGUAGES = extension("languages", "Languages", {
    languages: [
        { id: "markdown", extensions: [".md"] },
        { id: "json", extensions: [".json"] },
    ],
});

const FILES: Record<string, string> = {
    "plain/plain.code-snippets": PLAIN,
    "plain/markdown.code-snippets": MARKDOWN,
    "other/other.code-snippets": OTHER,
};

describe("editor.action.insertSnippet", () => {
    let workspace: ITempWorkspace;
    let harness: IAppHarness;

    afterEach(() => {
        harness.dispose();
        workspace.dispose();
    });

    /** `text` in `file.txt` with the caret at the end; the extensions' snippets registered. */
    function start(text: string, keybindings: unknown[] = [], file = "file.txt"): void {
        workspace = createTempWorkspace({ prefix: "diode-insert-snippet-", files: { [file]: text } });
        harness = createAppTestHarness({
            openFile: workspace.path(file),
            focusEditor: true,
            containerOverrides: (container) => {
                const languages = new LanguageRegistry();
                languages.register(LANGUAGES);
                container.bind(LanguageServiceDIToken, () => languages);
                container.bind(UserKeybindingsDIToken, () => keybindings as never);
            },
        });
        harness.container
            .get(SnippetsServiceDIToken)
            .registerExtensionSnippets(
                EXTENSIONS,
                (location) => Promise.resolve(FILES[location] ?? "{}"),
                makeLogger(),
            );
        harness.workbench.focusEditor();
        harness.testApp.sendKey("Ctrl+End");
    }

    function pane(): TextEditorPane<TextFileModel> {
        return harness.activeEditor() as TextEditorPane<TextFileModel>;
    }

    function screen(): string {
        harness.testApp.render();
        return harness.testApp.backend.screenToString();
    }

    function run(arg?: unknown): Promise<unknown> {
        return Promise.resolve(harness.commands.execute("editor.action.insertSnippet", arg));
    }

    async function openPicker(): Promise<void> {
        harness.testApp.sendKey("Ctrl+Shift+P");
        typeText(harness.testApp, "Insert Snippet");
        await vi.waitFor(() => {
            expect(screen()).toContain("Snippets: Insert Snippet");
        });
        harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
    }

    it("the palette's Snippets: Insert Snippet lists the file language's snippets by source; Enter inserts one with its tab stops", async () => {
        start("");
        await openPicker();
        const frame = screen();
        expect(frame).toContain("Other Snippets");
        expect(frame).toContain("Plain Snippets");
        expect(frame).toMatch(/#region\s+Region Start/);
        expect(frame).toMatch(/for\s+For Loop/);
        expect(frame).toContain("No Prefix");
        expect(frame).toContain("shrug");
        // Markdown's snippets are not for a plain text file.
        expect(frame).not.toContain("bold");
        // By source: Other before Plain.
        expect(frame.indexOf("shrug")).toBeLessThan(frame.indexOf("#region"));

        typeText(harness.testApp, "for");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("shrug");
        });
        harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        });
        expect(screen()).not.toContain("Select a snippet");
        expect(drawSelections(pane())).toBe("for ([i] = 0; [i] < n; [i]++) {\n    \n}");
    });

    it("the picker filters by the name and the description too", async () => {
        start("");
        await openPicker();
        typeText(harness.testApp, "folding");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("For Loop");
        });
        expect(screen()).toContain("#region");
        harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(pane().getText()).toBe("#region ");
        });
    });

    it("Escape closes the picker and inserts nothing", async () => {
        start("x");
        await openPicker();
        harness.testApp.sendKey("Escape");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("Select a snippet");
        });
        expect(pane().getText()).toBe("x");
    });

    it("a language without snippets: an empty picker that says so", async () => {
        start("", [], "notes.json");
        await openPicker();
        expect(screen()).toContain("No snippet available");
    });

    it("{ name } inserts the file language's snippet of that name, one without a prefix too, at every caret", async () => {
        start("a\nb");
        pane().viewState.selections = [createSelection(0, 1, 0, 1), createSelection(1, 1, 1, 1)];
        await run({ name: "No Prefix" });
        await vi.waitFor(() => {
            expect(pane().getText()).toBe("ano prefix \nbno prefix ");
        });
    });

    it("{ langId, name } takes the snippet of that language", async () => {
        start("");
        await run({ langId: "markdown", name: "Bold" });
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("**|**");
        });
    });

    it("an unknown langId, a name nobody has or one of another language: nothing", async () => {
        start("x");
        await run({ langId: "nope", name: "For Loop" });
        await run({ name: "Bold" });
        await run({ name: "Nothing" });
        expect(pane().getText()).toBe("x");
        expect(screen()).not.toContain("Select a snippet");
    });

    it("{ snippet } inserts the template; the selection before the call is TM_SELECTED_TEXT", async () => {
        start("word");
        pane().viewState.selections = [createSelection(0, 0, 0, 4)];
        await run({ snippet: "[$TM_SELECTED_TEXT$0](url)", name: "For Loop" });
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("[word|](url)");
        });
    });

    it("an argument of the wrong type is no argument: the picker opens", async () => {
        start("");
        void run({ snippet: 1, name: 2, langId: 3 });
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
    });

    it("a read-only editor: nothing, from a call or a key", async () => {
        start("x", [{ key: "ctrl+alt+k", command: "editor.action.insertSnippet", args: { snippet: "y" } }]);
        pane().readOnly = true;
        await run({ snippet: "y" });
        await run();
        harness.testApp.sendKey("Ctrl+Alt+K");
        // The palette does not list it: its precondition is read against the active editor.
        harness.testApp.sendKey("Ctrl+Shift+P");
        typeText(harness.testApp, "Insert Snippet");
        await vi.waitFor(() => {
            expect(screen()).toContain("Insert Snippet");
        });
        expect(screen()).not.toContain("Snippets: Insert Snippet");
        harness.testApp.sendKey("Escape");
        // An extension's call with the focus elsewhere: the key is false there, the editor itself is read-only.
        await harness.commands.execute("workbench.view.explorer");
        await vi.waitFor(() => {
            expect(harness.container.get(ContextKeyServiceDIToken).get("textInputFocus")).toBe(false);
        });
        await run({ snippet: "y" });
        await run();
        expect(pane().getText()).toBe("x");
        expect(screen()).not.toContain("Select a snippet");
    });

    it("keybindings.json: the rule's args reach the command", async () => {
        start("", [
            {
                key: "ctrl+alt+k",
                command: "editor.action.insertSnippet",
                args: { langId: "plaintext", name: "For Loop" },
            },
        ]);
        harness.testApp.sendKey("Ctrl+Alt+K");
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("for ([i] = 0; [i] < n; [i]++) {\n    \n}");
        });
    });
});
