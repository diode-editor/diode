import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createEditorPane, type TextEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import type { TextFileModelService } from "../../../services/textfile/common/textFileModelService.ts";

import { BulkEditBuffers } from "./bulkEditBuffers.ts";

let ws: ITempWorkspace;
const undoRedo = new UndoRedoService();
const panes: TextEditorPane[] = [];

beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-buffers-snippets-" });
});

afterEach(() => {
    for (const pane of panes.splice(0)) pane.dispose();
    ws.dispose();
});

function open(name: string, text: string): TextEditorPane {
    const file = path.join(ws.dir, name);
    fs.writeFileSync(file, text);
    const pane = createEditorPane({ file: Uri.file(file), undoRedoService: undoRedo });
    panes.push(pane);
    return pane;
}

function buffersOver(active: TextEditorPane, background: TextEditorPane): BulkEditBuffers {
    const editors = {
        getActiveTabEditor: () => active,
        getEditors: () => [background, active],
    } as unknown as IEditorService;
    return new BulkEditBuffers(editors, {} as unknown as TextFileModelService);
}

describe("BulkEditBuffers — snippet edits", () => {
    it("only the active editor's buffer takes snippet edits", () => {
        const active = open("a.txt", "a");
        const background = open("b.txt", "b");
        const buffers = buffersOver(active, background);

        const of = (pane: TextEditorPane) => buffers.get(pane.uri.toString()) as { applySnippetEdits?: unknown };
        expect(of(active).applySnippetEdits).toBeTypeOf("function");
        expect(of(background).applySnippetEdits).toBeUndefined();
    });

    it("one session over all edits, a plain one literal; the step goes to the caller and undoes it all", () => {
        const active = open("a.txt", "ab");
        const target = buffersOver(active, open("b.txt", "")).get(active.uri.toString());
        if (target === null || target === "read-only") throw new Error("no buffer");

        const step = target.applySnippetEdits?.([
            { range: createRange(0, 0, 0, 0), text: "${1:x}", insertAsSnippet: true },
            { range: createRange(0, 1, 0, 1), text: "$2" },
            { range: createRange(0, 2, 0, 2), text: "(${1})$0\n\tz", insertAsSnippet: true, keepWhitespace: true },
        ]);

        expect(active.getText()).toBe("xa$2b(x)\n\tz");
        expect(active.viewState.selections.map(({ anchor, active: end }) => [anchor, end])).toEqual([
            [
                { line: 0, character: 0 },
                { line: 0, character: 1 },
            ],
            [
                { line: 0, character: 6 },
                { line: 0, character: 7 },
            ],
        ]);
        expect(SnippetController2.get(active).isInSnippet).toBe(true);
        // Not in the document's own history: the bulk edit makes one step of it.
        expect(undoRedo.canUndo(active.undoContext)).toBe(false);

        void step?.undo();
        expect(active.getText()).toBe("ab");
    });

    it("the file variables resolve against the active editor's file", () => {
        const active = open("named.txt", "");
        const target = buffersOver(active, open("b.txt", "")).get(active.uri.toString());
        if (target === null || target === "read-only") throw new Error("no buffer");

        target.applySnippetEdits?.([{ range: createRange(0, 0, 0, 0), text: "$TM_FILENAME", insertAsSnippet: true }]);

        expect(active.getText()).toBe("named.txt");
    });
});
