import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { InlayHintsProvider } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";

// As upstream, where a tab switch is a model change of the editor and asks the providers again.
describe("Ctrl+click on a part of an inlay hint after the target was edited in another tab", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-hint-links-switch-",
            files: { "main.ts": "add(1);\n", "defs.ts": "function add(left: number) {}\n" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(80, 24) });
        h.workbench.openFile(ws.path("main.ts"));
        h.workbench.focusEditor();
    });
    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const active = () => h.container.get(EditorServiceDIToken).getActiveEditor();
    const caret = () => ({ uri: active()?.uri.toString(), ...active()?.viewState.selections[0].active });

    function hintRow(): { rows: string[]; y: number } {
        h.testApp.render();
        const rows = h.testApp.backend.screenToString().split("\n");
        return { rows, y: rows.findIndex((row) => row.includes("add(left:1);")) };
    }

    async function ctrlClickHint(): Promise<void> {
        await vi.waitFor(() => {
            expect(hintRow().y).toBeGreaterThan(0);
        });
        const { rows, y } = hintRow();
        const x = rows[y].indexOf("left:");
        for (const action of ["move", "press", "release"] as const) {
            simulateMouse(h.testApp, action, x, y, { ctrlKey: true });
        }
    }

    it("goes to where the parameter is now, not to where it was when the hints were first asked", async () => {
        const defs = Uri.file(ws.path("defs.ts")).toString();
        // A language server: it answers by the current text of `defs.ts`, one line lower after the edit.
        let line = 0;
        const target = () => ({ uri: defs, range: createRange(line, 13, line, 17) });
        const features = h.container.get(LanguageFeaturesServiceDIToken);
        features.definitionProvider.register("*", {
            provideDefinition: (request) =>
                Promise.resolve([{ uri: defs, range: createRange(request.line, request.character, request.line, 17) }]),
        });
        const provideInlayHints = vi.fn<InlayHintsProvider["provideInlayHints"]>((model) => {
            const label = [{ label: "left", location: target() }, { label: ":" }];
            const isMain = model.uri.toString().endsWith("main.ts");
            return {
                hints: isMain ? [{ position: { line: 0, character: 4 }, label }] : [],
                dispose: () => undefined,
            };
        });
        features.inlayHintsProvider.register("*", { provideInlayHints });

        await ctrlClickHint();
        await vi.waitFor(() => {
            expect(caret()).toMatchObject({ uri: defs, line: 0, character: 13 });
        });

        active()?.viewState.applyEdits([{ range: createRange(0, 0, 0, 0), text: "// The sum.\n" }], "test");
        line = 1;
        provideInlayHints.mockClear();
        h.workbench.openFile(ws.path("main.ts"));
        // Time for the hints of the tab that is shown again; whether they were asked, the caret below tells.
        await vi
            .waitFor(() => {
                expect(provideInlayHints).toHaveBeenCalled();
            })
            .catch(() => undefined);

        await ctrlClickHint();
        await vi.waitFor(() => {
            expect(caret()).toMatchObject({ uri: defs, line: 1, character: 13 });
        });
    });
});
