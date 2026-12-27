import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { setUnexpectedErrorHandler } from "../../../../base/common/errors.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { DefinitionProvider } from "../../../../editor/common/languages/iDefinitionSource.ts";
import type { InlayHintLabelPart } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../../../services/notification/browser/notificationService.ts";
import { DefinitionServiceDIToken } from "../../gotoDefinition/browser/definitionService.ts";

// From the mouse on the frame of the whole app to where the caret is and what has run.
describe("Ctrl+click on a part of an inlay hint", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-hint-links-",
            files: { "main.ts": "add(1);\n", "defs.ts": "// first\nfunction add(left: number) {}\n" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(80, 24) });
        h.workbench.openFile(ws.path("main.ts"));
        h.workbench.focusEditor();
    });
    afterEach(() => {
        setUnexpectedErrorHandler(() => undefined);
        h.dispose();
        ws.dispose();
    });

    const features = () => h.container.get(LanguageFeaturesServiceDIToken);
    const active = () => h.container.get(EditorServiceDIToken).getActiveEditor();
    const target = () => ({ uri: Uri.file(ws.path("defs.ts")).toString(), range: createRange(1, 13, 1, 17) });
    const toasts = () => h.container.get(NotificationServiceDIToken).passive();

    async function showHint(part: Omit<InlayHintLabelPart, "label">, displayName?: string): Promise<void> {
        const hint = { position: { line: 0, character: 4 }, label: [{ label: "left", ...part }, { label: ":" }] };
        features().inlayHintsProvider.register("*", {
            displayName,
            provideInlayHints: () => ({ hints: [hint], dispose: () => undefined }),
        });
        await vi.waitFor(() => {
            h.testApp.render();
            expect(h.testApp.backend.screenToString()).toContain("add(left:1);");
        });
    }

    function hintCell(): Point {
        const rows = h.testApp.backend.screenToString().split("\n");
        const y = rows.findIndex((row) => row.includes("add(left:1);"));
        return new Point(rows[y].indexOf("left:"), y);
    }

    function mouse(action: MouseToken["action"], ctrlKey: boolean): void {
        const { x, y } = hintCell();
        simulateMouse(h.testApp, action, x, y, { ctrlKey });
    }

    function ctrlClick(): void {
        mouse("press", true);
        mouse("release", true);
    }

    it("[api:InlayHintLabelPart.location] the part is underlined and goes to the definition at its location", async () => {
        const provideDefinition = vi.fn<DefinitionProvider["provideDefinition"]>(() => Promise.resolve([target()]));
        features().definitionProvider.register("*", { provideDefinition });
        await showHint({ location: target(), command: { id: "never", title: "" } });
        const execute = vi.spyOn(h.commands, "execute");

        mouse("move", true);
        h.testApp.render();
        const { style } = h.testApp.app.screen.getCell(hintCell());
        expect(style & StyleFlags.Underline).not.toBe(0);

        ctrlClick();
        await vi.waitFor(() => {
            expect(active()?.uri.toString()).toBe(target().uri);
        });
        expect(active()?.viewState.selections[0].active).toMatchObject({ line: 1, character: 13 });
        expect(provideDefinition.mock.calls.map(([request]) => request)).toMatchObject([
            { uri: target().uri, line: 1, character: 13 },
        ]);
        expect(execute).not.toHaveBeenCalledWith("never");
    });

    it("[api:InlayHintLabelPart.command] the command runs with its arguments, the caret stays", async () => {
        const handler = vi.fn();
        h.commands.register("test.run", handler);
        await showHint({ command: { id: "test.run", title: "Run", arguments: [1, "two"] } });
        ctrlClick();
        await vi.waitFor(() => {
            expect(handler).toHaveBeenCalledWith(1, "two");
        });
        expect(active()?.viewState.selections[0].active).toMatchObject({ line: 0, character: 0 });
        expect(toasts()).toEqual([]);
    });

    it("a failed command is an error toast that names the provider's extension", async () => {
        await showHint({ command: { id: "x", title: "", run: () => Promise.reject(new Error("boom")) } }, "My Hints");
        ctrlClick();
        await vi.waitFor(() => {
            expect(toasts()).toMatchObject([{ severity: "error", message: "boom\nSource: My Hints" }]);
        });
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).toContain("Source: My Hints");
    });

    it("a failure on the way to the definition goes to the unexpected errors, not to the process", async () => {
        const errors: unknown[] = [];
        setUnexpectedErrorHandler((error) => errors.push(error));
        const boom = new Error("boom");
        vi.spyOn(h.container.get(DefinitionServiceDIToken), "goToDefinitionAt").mockRejectedValue(boom);
        await showHint({ location: target() });
        ctrlClick();
        await vi.waitFor(() => {
            expect(errors).toEqual([boom]);
        });
    });
});
