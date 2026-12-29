import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { IBulkTextEdit } from "../../../../editor/common/languages/workspaceEdit.ts";
import { TrashService } from "../../../../platform/files/node/trashService.ts";
import { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import { type IBulkEditBuffer, type IBulkEditBuffers, NULL_BULK_EDIT_BUFFERS } from "../common/iBulkEditBuffers.ts";

import { WorkspaceEditService } from "./workspaceEditService.ts";

let ws: ITempWorkspace;

beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-wes-snippets-" });
});

afterEach(() => {
    ws.dispose();
});

const step = () => ({ label: "s", resources: [], undo: () => undefined, redo: () => undefined });

function serviceOver(buffers: IBulkEditBuffers): WorkspaceEditService {
    return new WorkspaceEditService(
        new UndoRedoService(),
        new TrashService(),
        createTestConfigurationService({ "files.enableTrash": false }),
        buffers,
        diskFileService(),
    );
}

/** One open buffer; with `snippets` it is the active editor's. */
function serviceWith(text: string, snippets: boolean) {
    const buffer = {
        text: () => text,
        applyEdits: vi.fn(step),
        setEol: () => null,
        save: () => Promise.resolve(),
        ...(snippets ? { applySnippetEdits: vi.fn(step) } : {}),
    } satisfies IBulkEditBuffer;
    return { service: serviceOver({ ...NULL_BULK_EDIT_BUFFERS, get: () => buffer }), buffer };
}

const snippet = (character: number, text: string, keepWhitespace?: boolean): IBulkTextEdit => ({
    range: createRange(0, character, 0, character),
    text,
    insertAsSnippet: true,
    ...(keepWhitespace === undefined ? {} : { keepWhitespace }),
});
const RESOURCE = Uri.file("/proj/a.txt").toString();

describe("WorkspaceEditService — SnippetTextEdit (upstream EditorEditTask)", () => {
    it("a snippet among the edits of the active editor's resource sends them all to the snippet path, clamped", async () => {
        const { service, buffer } = serviceWith("ab", true);
        const plain = { range: createRange(0, 1, 0, 99), text: "$x" };

        expect(
            await service.applyWorkspaceEdit(
                [{ resource: RESOURCE, edits: [snippet(0, "${1:f}", false), plain] }],
                "Edit",
            ),
        ).toBe(true);

        expect(buffer.applySnippetEdits).toHaveBeenCalledWith([
            snippet(0, "${1:f}", false),
            { range: createRange(0, 1, 0, 2), text: "$x" },
        ]);
        expect(buffer.applyEdits).not.toHaveBeenCalled();
    });

    it("plain edits only: the text path, even in the active editor", async () => {
        const { service, buffer } = serviceWith("ab", true);

        await service.applyWorkspaceEdit(
            [{ resource: RESOURCE, edits: [{ range: createRange(0, 0, 0, 0), text: "$1" }] }],
            "Edit",
        );

        expect(buffer.applyEdits).toHaveBeenCalledWith([{ range: createRange(0, 0, 0, 0), text: "$1" }], "Edit");
        expect(buffer.applySnippetEdits).not.toHaveBeenCalled();
    });

    it("any other buffer gets the snippet's text, the flags gone", async () => {
        const { service, buffer } = serviceWith("ab", false);

        await service.applyWorkspaceEdit([{ resource: RESOURCE, edits: [snippet(1, "<${1:x}>$0\\$", true)] }], "Edit");

        expect(buffer.applyEdits).toHaveBeenCalledWith([{ range: createRange(0, 1, 0, 1), text: "<x>$" }], "Edit");
    });

    it("a file with no buffer at all gets the text on disk", async () => {
        const file = path.join(ws.dir, "a.txt");
        fs.writeFileSync(file, "ab");
        const service = serviceOver(NULL_BULK_EDIT_BUFFERS);

        expect(
            await service.applyWorkspaceEdit(
                [{ resource: Uri.file(file).toString(), edits: [snippet(1, "(${1:x})")] }],
                "Edit",
            ),
        ).toBe(true);

        expect(fs.readFileSync(file, "utf8")).toBe("a(x)b");
    });
});
