import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDebugViewletHarness, type IDebugViewletHarness } from "../../../../../TestUtils/debugViewletHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import { BREAKPOINTS_VIEW_ID } from "../common/debug.ts";
import type { DebugModel } from "../common/debugModel.ts";

import { DebugServiceDIToken } from "./debugService.ts";

describe("BREAKPOINTS with several workspace folders", () => {
    let t: IDebugViewletHarness;
    let ws: ITempWorkspace;

    beforeEach(async () => {
        ws = createTempWorkspace({
            files: { "web/src/index.ts": "a\n", "api/src/index.ts": "a\n", "api/main.ts": "a\n" },
        });
        t = await createDebugViewletHarness(ws.dir);
        // BREAKPOINTS alone in the sidebar.
        const views = t.h.container.get(ViewsServiceDIToken);
        for (const { id } of views.getContainerViews("workbench.view.debug")) {
            if (id !== BREAKPOINTS_VIEW_ID) views.setViewVisible(id, false);
        }
        t.h.workbench.openWorkspaceFile(ws.path("w.code-workspace"), {
            folders: [
                { path: ws.path("web"), name: "web" },
                { path: ws.path("api"), name: "server" },
            ],
        });
        const model = t.h.container.get(DebugServiceDIToken).getModel() as DebugModel;
        for (const file of ["web/src/index.ts", "api/src/index.ts", "api/main.ts"]) {
            model.addBreakpoints(Uri.file(ws.path(file)), [{ lineNumber: 1 }]);
        }
    });

    afterEach(async () => {
        await t.dispose();
        ws.dispose();
    });

    it("the list and the tree tell files of one name apart by the folder", async () => {
        await vi.waitFor(() => {
            const shown = t.screen();
            expect(shown).toContain("● index.ts web • src");
            expect(shown).toContain("● index.ts server • src");
            expect(shown).toMatch(/● main\.ts server {2}/u);
        });

        await t.h.commands.execute("workbench.debug.viewlet.action.toggleBreakpointsPresentation");
        await vi.waitFor(() => {
            const shown = t.screen();
            expect(shown).toContain("▾ [✓] index.ts web • src");
            expect(shown).toContain("▾ [✓] index.ts server • src");
        });
    });
});
