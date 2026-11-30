import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../../TestUtils/snippetPane.ts";
import { type ISnippetsApp, startSnippetsApp } from "../../../../../../TestUtils/snippetsApp.ts";
import { createSelection } from "../../../../../editor/common/core/iSelection.ts";

const SNIPPETS = {
    plaintext: {
        Bold: { prefix: "bold", body: "<b>$TM_SELECTED_TEXT</b>$0" },
        Quote: { body: '"${SELECTION}"', description: "No prefix, by name" },
        Plain: { prefix: "plain", body: "plain $0" },
        Page: { prefix: "page", body: "<p>$TM_SELECTED_TEXT</p>", isFileTemplate: true },
    },
};

describe("editor.action.surroundWithSnippet", () => {
    let app: ISnippetsApp;

    afterEach(() => {
        app.dispose();
    });

    function start(text: string, file?: string): void {
        app = startSnippetsApp({ text, file, snippets: SNIPPETS });
    }

    async function openPicker(): Promise<void> {
        await app.runFromPalette("Surround with", "Snippets: Surround with Snippet...");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("Select a snippet");
        });
    }

    it("the palette lists the snippets that take the selection; the picked one wraps it", async () => {
        start("one word");
        app.pane().viewState.selections = [createSelection(0, 4, 0, 8)];
        await openPicker();
        const frame = app.screen();
        expect(frame).toMatch(/bold\s+Bold/);
        expect(frame).toContain("Quote");
        // No selection variable; a file template.
        expect(frame).not.toContain("plain");
        expect(frame).not.toContain("page");
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(app.pane())).toBe("one <b>word</b>|");
        });
        expect(app.screen()).not.toContain("Select a snippet");
    });

    it("every selection is wrapped", async () => {
        start("ab cd");
        app.pane().viewState.selections = [createSelection(0, 0, 0, 2), createSelection(0, 3, 0, 5)];
        await openPicker();
        app.harness.testApp.sendKey("ArrowDown");
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(app.pane().getText()).toBe('"ab" "cd"');
        });
    });

    it("Escape wraps nothing", async () => {
        start("word");
        app.pane().viewState.selections = [createSelection(0, 0, 0, 4)];
        await openPicker();
        app.harness.testApp.sendKey("Escape");
        await vi.waitFor(() => {
            expect(app.screen()).not.toContain("Select a snippet");
        });
        expect(app.pane().getText()).toBe("word");
    });

    it("a language without such snippets: an empty picker that says so", async () => {
        start("{}", "data.json");
        app.pane().viewState.selections = [createSelection(0, 0, 0, 2)];
        await openPicker();
        expect(app.screen()).toContain("No snippet available");
    });

    it("the palette offers it only with a selection, in a writable editor; a read-only one is left alone", async () => {
        start("word");
        app.harness.testApp.sendKey("Ctrl+Shift+P");
        typeText(app.harness.testApp, "Surround with");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("Surround with");
        });
        expect(app.screen()).not.toContain("Snippets: Surround with Snippet...");
        app.harness.testApp.sendKey("Escape");

        // A selection by keys: the precondition's keys are read on a key.
        app.harness.testApp.sendKey("Shift+End");
        // The keys still say writable: the command itself checks the editor.
        app.pane().readOnly = true;
        await app.harness.commands.execute("editor.action.surroundWithSnippet");
        expect(app.screen()).not.toContain("Select a snippet");
        expect(app.pane().getText()).toBe("word");
    });
});
