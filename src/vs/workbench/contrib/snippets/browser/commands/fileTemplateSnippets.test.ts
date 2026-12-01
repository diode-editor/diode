import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../../TestUtils/snippetPane.ts";
import { type ISnippetsApp, startSnippetsApp } from "../../../../../../TestUtils/snippetsApp.ts";

const SNIPPETS = {
    plaintext: {
        Letter: { prefix: "letter", body: "Dear ${1:name},\n$0", description: "A letter", isFileTemplate: true },
        Line: { prefix: "line", body: "line $0" },
    },
    markdown: {
        Readme: { body: "# ${1:Title}\n$0", description: "Project readme", isFileTemplate: true },
        Guide: { body: "## ${1:Step}\n$0", isFileTemplate: true },
    },
    "": {
        Notes: { prefix: "notes", body: "notes $TM_FILENAME$0", isFileTemplate: true },
    },
};

describe("workbench.action.populateFileFromSnippet", () => {
    let app: ISnippetsApp;

    afterEach(() => {
        app.dispose();
    });

    async function openPicker(
        text: string,
        file?: string,
        snippets: Record<string, unknown> = SNIPPETS,
    ): Promise<void> {
        app = startSnippetsApp({ text, file, snippets });
        await app.openSnippetPicker("Fill File with Snippet", "Snippets: Fill File with Snippet");
    }

    it("lists every language's file templates under the language; the picked one replaces the text in its language", async () => {
        await openPicker("old\ntext");
        const rows = app.screen().split("\n");
        const row = (label: string): number => rows.findIndex((line) => line.includes(label));
        // One header per language, on its first row.
        expect(rows[row("Guide")]).toContain("Markdown");
        expect(rows[row("Readme")]).not.toContain("Markdown");
        // Named only: the name is not repeated as the description.
        expect(rows[row("Readme")].match(/Readme/g)).toHaveLength(1);
        expect(rows[row("letter")]).toMatch(/letter\s+Letter\s+Plain Text/);
        // A template without a language first, in a group of its own; not a snippet that is no template.
        expect(row("notes")).toBeLessThan(row("Guide"));
        expect(row("Readme")).toBeLessThan(row("letter"));
        expect(row("line ")).toBe(-1);

        // Filtered by the description too.
        typeText(app.harness.testApp, "project");
        await vi.waitFor(() => {
            expect(app.screen()).not.toContain("letter");
        });
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(app.pane())).toBe("# [Title]\n");
        });
        expect(app.pane().languageId).toBe("markdown");
        expect(app.screen()).toContain("Markdown");
    });

    it("a template without a language keeps the file's; its variables resolve", async () => {
        await openPicker("x");
        typeText(app.harness.testApp, "notes");
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(app.pane().getText()).toBe("notes file.txt");
        });
        expect(app.pane().languageId).toBe("plaintext");
    });

    it("no file templates: an empty picker that says so; Escape changes nothing", async () => {
        app = startSnippetsApp({ text: "x", snippets: { plaintext: { Line: SNIPPETS.plaintext.Line } } });
        const run = app.harness.commands.execute("workbench.action.populateFileFromSnippet");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("No snippet available");
        });
        app.harness.testApp.sendKey("Escape");
        await expect(run).resolves.toBeUndefined();
        expect(app.screen()).not.toContain("Select a snippet");
        expect(app.pane().getText()).toBe("x");
    });

    it("a read-only editor is left alone", async () => {
        app = startSnippetsApp({ text: "x", snippets: SNIPPETS });
        app.pane().readOnly = true;
        await app.harness.commands.execute("workbench.action.populateFileFromSnippet");
        expect(app.screen()).not.toContain("Select a snippet");
    });

    it("no editor: nothing", async () => {
        app = startSnippetsApp({ text: "x", snippets: SNIPPETS });
        await app.harness.commands.execute("workbench.action.closeAllEditors");
        await expect(app.harness.commands.execute("workbench.action.populateFileFromSnippet")).resolves.toBeUndefined();
        expect(app.screen()).not.toContain("Select a snippet");
    });
});
