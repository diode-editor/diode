import * as fs from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
    type IExtensionHarness,
    provideCodeActions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

/**
 * `SnippetTextEdit` in a `WorkspaceEdit` (#1291), upstream `EditorEditTask`: the active editor's file gets a snippet
 * session, any other file — closed or in a background tab — the template's text.
 */
describe("ExtensionHost — SnippetTextEdit in a WorkspaceEdit (subprocess)", () => {
    let harness: IExtensionHarness | undefined;

    afterEach(async () => {
        await harness?.dispose();
        harness = undefined;
    });

    async function setup(content: string) {
        const h = await createExtensionTestHarness({
            initialFile: { name: "main.txt", content },
            extensions: [extensionFixture("test.appliesSnippetEdits", "appliesSnippetEdits.cjs")],
        });
        harness = h;
        await settle();
        const editor = (): TextEditorPane => {
            const pane = h.group.getActiveEditor();
            expect(pane).toBeInstanceOf(TextEditorPane);
            return pane!;
        };
        const selections = (): number[][] =>
            editor().viewState.selections.map(({ anchor, active }) => [
                anchor.line,
                anchor.character,
                active.line,
                active.character,
            ]);
        const frame = (): string => {
            h.app.render();
            return h.app.backend.screenToString();
        };
        return { h, editor, selections, frame };
    }

    it("[api:SnippetTextEdit] [api:workspace.applyEdit] the active file gets a session, Tab walks it; a closed file gets the text", async () => {
        const { h, editor, selections, frame } = await setup("hello\nworld");
        const other = h.writeFile("other.txt", "rest");

        await expect(h.commandRegistry.execute("test.snippetEdit.apply", other)).resolves.toBe(true);
        await settle();

        expect(editor().getText()).toBe("foobarhello\nworld");
        expect(selections()).toEqual([[0, 0, 0, 3]]);
        // The extension sees the session's selection once the edit has resolved, as upstream's test asserts.
        await expect(h.commandRegistry.execute("test.snippetEdit.selections")).resolves.toEqual([[0, 0, 0, 3]]);
        const session = SnippetController2.get(editor());
        expect(session.isInSnippet).toBe(true);
        session.next();
        expect(selections()).toEqual([[0, 3, 0, 6]]);
        expect(frame()).toContain("foobarhello");

        // The other file was not open: its model got the text, the disk has not changed yet.
        h.group.openFile(other);
        await settle();
        expect(editor().getText()).toBe("<x>rest");
        expect(SnippetController2.get(editor()).isInSnippet).toBe(false);
        expect(fs.readFileSync(other, "utf8")).toBe("rest");
    });

    it("[api:SnippetTextEdit] a file in a background tab gets the text; one Ctrl+Z takes back both and ends the session", async () => {
        const { h, editor } = await setup("hello");
        const other = h.writeFile("other.txt", "rest");
        h.group.openFile(other);
        const background = editor();
        h.group.openFile(`${h.tmpDir}/main.txt`);
        await settle();
        expect(editor()).not.toBe(background);

        await expect(h.commandRegistry.execute("test.snippetEdit.apply", other)).resolves.toBe(true);
        await settle();

        expect(background.getText()).toBe("<x>rest");
        expect(SnippetController2.get(background).isInSnippet).toBe(false);
        expect(SnippetController2.get(editor()).isInSnippet).toBe(true);

        editor().undo();
        await settle();

        expect(editor().getText()).toBe("hello");
        expect(background.getText()).toBe("rest");
        expect(SnippetController2.get(editor()).isInSnippet).toBe(false);
    });

    it("[api:SnippetTextEdit.keepWhitespace] true inserts the lines as they are, otherwise they get the line's indentation", async () => {
        const { h, editor } = await setup("This is line 1\n  ");

        await expect(h.commandRegistry.execute("test.snippetEdit.lines", true)).resolves.toBe(true);
        await settle();
        expect(editor().getText()).toBe("This is line 1\n  This is line 2\n  This is line 3");

        editor().undo();
        await settle();
        await h.commandRegistry.execute("test.snippetEdit.lines", undefined);
        await settle();
        // Tabs here: the harness does not insert spaces.
        expect(editor().getText()).toBe("This is line 1\n  This is line 2\n\tThis is line 3");
    });

    it("[api:SnippetTextEdit] a quick fix with a snippet edit goes the same way: a session in the active editor", async () => {
        const { h, editor, selections } = await setup("x");
        const uri = editor().uri.toString();
        const actions = await provideCodeActions(h, {
            uri,
            languageId: "plaintext",
            versionId: documentVersion(h, uri),
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            only: "quickfix",
        });
        expect(actions.map((action) => action.title)).toEqual(["Wrap in a call"]);

        expect(await h.host.applyCodeAction(actions[0].id)).toBe(true);
        await settle();

        expect(editor().getText()).toBe("call(arg)x");
        expect(selections()).toEqual([[0, 5, 0, 8]]);
        expect(SnippetController2.get(editor()).isInSnippet).toBe(true);
    });
});
