import { describe, expect, it, vi } from "vitest";

import { Uri } from "../../../base/common/uri.ts";
import type { IBulkEditService } from "../../contrib/bulkEdit/common/iBulkEditService.ts";
import type { IEditorGroupsService } from "../../services/editor/common/editorGroupsService.ts";
import type { IEditorService } from "../../services/editor/common/editorService.ts";

import { EditorOptionsServiceAdapter } from "./editorOptionsServiceAdapter.ts";

const NO_BULK_EDITS: IBulkEditService = { applyWorkspaceEdit: () => Promise.resolve(false) };
const MAIN = Uri.file("/proj/main.go");

function createAdapter(fake: Partial<IEditorService>): EditorOptionsServiceAdapter {
    const editors = fake as IEditorService;
    return new EditorOptionsServiceAdapter(editors, editors as unknown as IEditorGroupsService, NO_BULK_EDITS);
}

describe("EditorOptionsServiceAdapter.saveAll / save", () => {
    it("saveAll: includeUntitled becomes a service option, the answer is its verdict", async () => {
        const saveAll = vi.fn(() => Promise.resolve(false));
        const adapter = createAdapter({ saveAll });

        await expect(adapter.saveAll(true)).resolves.toBe(false);
        await adapter.saveAll(false);

        expect(saveAll.mock.calls).toStrictEqual([[{ includeUntitled: true }], [{ includeUntitled: false }]]);
    });

    it("save: resource string goes to Uri and back; not saved yields null", async () => {
        const save = vi.fn((resource: Uri) => Promise.resolve(resource.path === MAIN.path ? resource : undefined));
        const adapter = createAdapter({ save });

        await expect(adapter.save(MAIN.toString())).resolves.toBe(MAIN.toString());
        expect(save.mock.calls[0]?.[0].toString()).toBe(MAIN.toString());
        await expect(adapter.save(Uri.file("/proj/other.go").toString())).resolves.toBeNull();
    });

    it("[api:workspace.saveAs] save with saveAs: the option reaches the service, the picked file comes back", async () => {
        const picked = Uri.file("/proj/b.go");
        const save = vi.fn((_resource: Uri, options?: { saveAs?: boolean }) =>
            Promise.resolve(options?.saveAs === true ? picked : undefined),
        );
        const adapter = createAdapter({ save });

        await expect(adapter.save(MAIN.toString(), { saveAs: true })).resolves.toBe(picked.toString());
        expect(save.mock.calls[0]?.[1]).toStrictEqual({ saveAs: true });
    });
});
