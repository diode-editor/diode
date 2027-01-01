import * as path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../../TestUtils/AppTestHarness.ts";
import { makeLogger } from "../../../../../../TestUtils/configurationLayersFixture.ts";
import { typeText } from "../../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../../TestUtils/snippetPane.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../../../base/common/uri.ts";
import { createSelection } from "../../../../../editor/common/core/iSelection.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import { SnippetController2 } from "../../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { ClipboardDIToken } from "../../../../../platform/clipboard/common/iClipboard.ts";
import { ContextKeyServiceDIToken } from "../../../../../platform/contextkey/common/contextKeyService.ts";
import type { IExtension } from "../../../../../platform/extensions/common/iExtension.ts";
import { IFileServiceDIToken } from "../../../../../platform/files/common/files.ts";
import { UserKeybindingsDIToken } from "../../../../../platform/keybinding/common/userKeybindings.ts";
import type { TextEditorPane } from "../../../../browser/parts/editor/textEditorPane.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { LanguageRegistry } from "../../../../services/language/common/languageRegistry.ts";
import type { TextFileModel } from "../../../../services/textfile/common/textFileModel.ts";
import { IUserDataProfileServiceDIToken } from "../../../../services/userDataProfile/common/userDataProfile.ts";
import { SnippetsServiceDIToken } from "../snippetsService.ts";

const PLAIN = JSON.stringify({
    "For Loop": {
        prefix: "for",
        body: ["for (${1:i} = 0; $1 < ${2:n}; $1++) {", "\t$0", "}"],
        description: "Counting loop",
    },
    "Region Start": { prefix: "#region", body: "#region $0", description: "Folding Region Start" },
    "No Prefix": { body: "no prefix $0", description: "Only by name" },
});
const MARKDOWN = JSON.stringify({ Bold: { prefix: "bold", body: "**$1**$0" } });
/** For every language, but in Markdown files only. */
const GLOBAL = JSON.stringify({ Anywhere: { prefix: "anywhere", body: "anywhere $TM_FILENAME$0", include: ["*.md"] } });
const OTHER = JSON.stringify({
    Shrug: { prefix: "shrug", body: "¯\\\\_(ツ)_/¯" },
    Paste: { prefix: "paste", body: "<$CLIPBOARD>" },
});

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
    extension("global", "Global Snippets", { snippets: [{ path: "./global.code-snippets" }] }),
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
    "global/global.code-snippets": GLOBAL,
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
            workspaceFolder: workspace.dir,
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
        // A group's label on its first row only; the name is not repeated for a snippet without a prefix.
        const rows = frame.split("\n");
        expect(rows.filter((row) => row.includes("Plain Snippets"))).toEqual([
            expect.stringMatching(/for\s+For Loop\s+Plain Snippets/),
        ]);
        // The second line: the description, or the body of a snippet without one.
        const below = (text: string): string => rows[rows.findIndex((row) => row.includes(text)) + 1];
        expect(below("For Loop")).toContain("│ Counting loop ");
        expect(below("Shrug")).toContain("│ ¯\\\\_(ツ)_/¯ ");
        expect(rows.find((row) => row.includes("No Prefix"))?.match(/No Prefix/g)).toHaveLength(1);
        // Its `include` leaves this file out.
        expect(frame).not.toContain("anywhere");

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

    it("user and workspace snippets come first, under `User Snippets` and `Workspace Snippets`", async () => {
        start("");
        const files = harness.container.get(IFileServiceDIToken);
        const write = async (location: string, content: unknown): Promise<void> => {
            await files.createFolder(Uri.file(path.dirname(location)));
            await files.writeFile(Uri.file(location), new TextEncoder().encode(JSON.stringify(content)));
        };
        const snippetsHome = harness.container.get(IUserDataProfileServiceDIToken).currentProfile.snippetsHome;
        await write(path.join(snippetsHome, "plaintext.json"), { Mine: { prefix: "mine", body: "mine" } });
        await write(workspace.path(".diode/x.code-snippets"), { Ours: { prefix: "ours", body: "ours" } });
        await openPicker();
        const rows = screen().split("\n");
        const row = (label: string): number => rows.findIndex((line) => line.includes(label));
        expect(rows[row("mine")]).toMatch(/mine\s+Mine\s+User Snippets/);
        expect(rows[row("ours")]).toMatch(/ours\s+Ours\s+Workspace Snippets/);
        expect(row("mine")).toBeLessThan(row("ours"));
        expect(row("ours")).toBeLessThan(row("Other Snippets"));
    });

    it("the picker filters by the name and the description too", async () => {
        start("");
        await openPicker();
        typeText(harness.testApp, "for loop");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("#region");
        });
        expect(screen()).toContain("For Loop");
        for (const _ of "for loop") harness.testApp.sendKey("Backspace");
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
        const call = run();
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
        harness.testApp.sendKey("Escape");
        await expect(call).resolves.toBeUndefined();
        expect(screen()).not.toContain("Select a snippet");
        expect(pane().getText()).toBe("x");
    });

    it("Enter closes the picker at once, before the clipboard the snippet needs is read", async () => {
        start("");
        let paste: (text: string) => void = () => undefined;
        vi.spyOn(harness.container.get(ClipboardDIToken), "readText").mockReturnValue(
            new Promise((resolve) => {
                paste = resolve;
            }),
        );
        void run();
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
        typeText(harness.testApp, "paste");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("shrug");
        });
        expect(screen()).toContain("Paste");
        harness.testApp.sendKey("Enter");
        // The row is the name; the query shows only `paste`.
        await vi.waitFor(() => {
            expect(screen()).not.toContain("Paste");
        });
        expect(pane().getText()).toBe("");
        paste("text");
        await vi.waitFor(() => {
            expect(pane().getText()).toBe("<text>");
        });
    });

    it("Enter with no row left closes the picker and inserts nothing", async () => {
        start("x");
        const call = run();
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
        typeText(harness.testApp, "zzzz");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("shrug");
        });
        harness.testApp.sendKey("Enter");
        await expect(call).resolves.toBeUndefined();
        expect(screen()).not.toContain("zzzz");
        expect(pane().getText()).toBe("x");
    });

    it("without an active editor: nothing", async () => {
        start("x");
        await harness.commands.execute("workbench.action.closeAllEditors");
        await vi.waitFor(() => {
            expect(harness.container.get(EditorServiceDIToken).getActiveEditor()).toBeNull();
        });
        await expect(run({ snippet: "y" })).resolves.toBeUndefined();
    });

    it("by name, a file's include and exclude do not apply; the variables resolve", async () => {
        start("");
        await run({ name: "Anywhere" });
        await vi.waitFor(() => {
            expect(pane().getText()).toBe("anywhere file.txt");
        });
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
        // A snippet for every language, of a language nobody registered.
        await run({ langId: "nope", name: "Anywhere" });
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

    it("null is no argument: the picker opens", async () => {
        start("");
        void run(null);
        await vi.waitFor(() => {
            expect(screen()).toContain("Select a snippet");
        });
    });

    it("an empty snippet or langId is none, as upstream's truthiness: the snippet of the name goes in", async () => {
        start("");
        await run({ snippet: "", langId: "", name: "No Prefix" });
        await vi.waitFor(() => {
            expect(pane().getText()).toBe("no prefix ");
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
